ALTER TABLE `segment_takes` ADD `fps` integer DEFAULT 24 NOT NULL;--> statement-breakpoint
ALTER TABLE `segments` ADD `gen_fps` integer;