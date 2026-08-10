import type { LegalSource } from "../types";
import type { AuthorityIndexDb } from "./db";
import { aliasesForAuthority } from "./identity";
import type { AuthorityVersionInput, IndexedAuthority, RunAuthorityInput } from "./types";

type IdRow = { authority_id: string; version_id?: string };

/** Durable repository only. It does not decide whether a provider permits storage. */
export class AuthorityIndexStore {
  constructor(private readonly sql: AuthorityIndexDb) {}

  async createRun(input: { questionHash: string; planHash: string; asOfDate?: string }): Promise<string> {
    const [run] = await this.sql`
      insert into research_evidence_runs (question_hash, plan_hash, as_of_date)
      values (${input.questionHash}, ${input.planHash}, ${input.asOfDate ?? null})
      returning id as run_id
    ` as Array<{ run_id: string }>;
    if (!run?.run_id) throw new Error("Evidence run insert returned no id.");
    return run.run_id;
  }

  async putVersion(input: AuthorityVersionInput): Promise<{ authorityId: string; versionId: string }> {
    const { identity, source } = input;
    const [authority] = await this.sql`
      insert into research_authorities (
        canonical_key, provider, provider_record_id, jurisdiction, legal_systems,
        authority_type, title, canonical_citation, court, decision_date,
        precedential_status, official_url, storage_permission, reuse_permission,
        last_checked_at
      ) values (
        ${identity.canonicalKey}, ${identity.provider}, ${identity.providerRecordId},
        ${identity.jurisdiction}, ${identity.legalSystems}, ${identity.type},
        ${source.title}, ${identity.canonicalCitation ?? null}, ${source.court ?? null},
        ${source.date ?? null}, ${source.precedentialStatus ?? null}, ${source.url},
        ${input.storagePermission}, ${input.reusePermission}, now()
      )
      on conflict (canonical_key) do update set
        title = excluded.title,
        canonical_citation = excluded.canonical_citation,
        court = excluded.court,
        decision_date = excluded.decision_date,
        precedential_status = excluded.precedential_status,
        official_url = excluded.official_url,
        storage_permission = excluded.storage_permission,
        reuse_permission = excluded.reuse_permission,
        last_checked_at = now()
      returning id as authority_id
    ` as IdRow[];
    if (!authority) throw new Error("Authority upsert returned no id.");

    const mayStoreText = input.storagePermission !== "metadata-only";
    const [version] = await this.sql`
      insert into research_authority_versions (
        authority_id, content_hash, metadata_hash, as_of_date, valid_from,
        valid_to, normalized_text, source_snapshot
      ) values (
        ${authority.authority_id}, ${input.contentHash}, ${input.metadataHash},
        ${input.asOfDate ?? null}, ${input.validFrom ?? null}, ${input.validTo ?? null},
        ${mayStoreText ? source.excerpt : null},
        ${JSON.stringify({ ...source, excerpt: mayStoreText ? source.excerpt : "" })}::jsonb
      )
      on conflict (authority_id, content_hash, metadata_hash) do update set
        last_seen_at = now()
      returning id as version_id
    ` as IdRow[];
    if (!version?.version_id) throw new Error("Authority version upsert returned no id.");

    for (const alias of aliasesForAuthority(source)) {
      await this.sql`
        insert into research_authority_aliases (
          authority_id, alias_family, normalized_value, display_value
        ) values (
          ${authority.authority_id}, ${alias.family}, ${alias.normalizedValue}, ${alias.displayValue}
        )
        on conflict (alias_family, normalized_value) do nothing
      `;
    }
    return { authorityId: authority.authority_id, versionId: version.version_id };
  }

  async findByAlias(family: string, normalizedValue: string): Promise<IndexedAuthority | null> {
    const rows = await this.sql`
      select
        a.id as authority_id,
        v.id as version_id,
        a.canonical_key,
        v.content_hash,
        v.source_snapshot,
        a.last_checked_at
      from research_authority_aliases x
      join research_authorities a on a.id = x.authority_id
      join lateral (
        select * from research_authority_versions av
        where av.authority_id = a.id
        order by av.created_at desc
        limit 1
      ) v on true
      where x.alias_family = ${family} and x.normalized_value = ${normalizedValue}
      limit 1
    ` as Array<{
      authority_id: string;
      version_id: string;
      canonical_key: string;
      content_hash: string;
      source_snapshot: LegalSource;
      last_checked_at: string;
    }>;
    const row = rows[0];
    return row ? {
      authorityId: row.authority_id,
      versionId: row.version_id,
      canonicalKey: row.canonical_key,
      contentHash: row.content_hash,
      source: row.source_snapshot,
      lastCheckedAt: row.last_checked_at,
    } : null;
  }

  async attachToRun(input: RunAuthorityInput): Promise<void> {
    await this.sql`
      insert into research_run_authorities (
        run_id, authority_version_id, issue_ids, chunk_ids, retrieval_source,
        selection_score, authority_weight
      ) values (
        ${input.runId}, ${input.versionId}, ${input.issueIds}, ${input.chunkIds},
        ${input.retrievalSource}, ${input.selectionScore ?? null}, ${input.authorityWeight ?? null}
      )
      on conflict (run_id, authority_version_id) do update set
        issue_ids = excluded.issue_ids,
        chunk_ids = excluded.chunk_ids,
        retrieval_source = excluded.retrieval_source,
        selection_score = excluded.selection_score,
        authority_weight = excluded.authority_weight
    `;
  }
}
