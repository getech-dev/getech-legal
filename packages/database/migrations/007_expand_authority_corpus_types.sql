alter table authority_sources
  drop constraint if exists authority_sources_corpus_type_check;

alter table authority_sources
  add constraint authority_sources_corpus_type_check
  check (corpus_type in (
    'constitution',
    'statute',
    'regulation',
    'register',
    'session-law',
    'court-rule',
    'executive-order',
    'attorney-general-opinion',
    'case-law'
  ));
