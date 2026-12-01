ALTER TABLE project_drafts
  ADD COLUMN forms_touched boolean NOT NULL DEFAULT false,
  ADD COLUMN tags_touched  boolean NOT NULL DEFAULT false;
