alter table pilot_research_history
  drop constraint if exists pilot_research_history_question_check;

alter table pilot_research_history
  add constraint pilot_research_history_question_check
  check (char_length(question) between 12 and 120000);

-- Forward-only in production: reducing this limit later requires first proving
-- that no retained row exceeds the replacement ceiling.
