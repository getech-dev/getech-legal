import { isSubstantive } from "../../src/evidence";
import { searchCaOpenCaseLaw } from "../../src/providers/a2aj";
import { group, heading, note, observed } from "./harness";

export async function run(): Promise<void> {
  heading("Canada combined retrieval — A2AJ text + CanLII identity");
  group("canada-live-combined");
  try {
    const sources = await searchCaOpenCaseLaw(
      "summary judgment culture shift proportionality genuine issue for trial",
      6,
    );
    const confirmed = sources.filter((source) =>
      source.meta?.some(
        (entry) => entry.label === "CanLII" && entry.value.startsWith("Citation confirmed"),
      ),
    );
    observed("combined retrieval returns Canadian judgments", sources.length > 0, true);
    observed("the governing Hryniak decision is found", sources.some((source) => /2014\s+SCC\s+7/i.test(source.citation ?? "")), true);
    observed("Ontario appellate coverage participates", sources.some((source) => /ONCA/i.test(source.citation ?? "")), true);
    observed("at least three records carry usable judgment text", sources.filter(isSubstantive).length >= 3, true);
    observed("at least four returned identities are confirmed by CanLII", confirmed.length >= 4, true);
    note(`${sources.length} retrieved · ${sources.filter(isSubstantive).length} with usable text · ${confirmed.length} confirmed by CanLII`);
  } catch (error) {
    observed("combined Canadian repositories answer", false, true);
    note(`live combined check unavailable: ${error instanceof Error ? error.message : String(error)}`);
  }
}
