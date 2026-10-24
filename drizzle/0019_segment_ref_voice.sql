ALTER TABLE `segments` ADD `ref_voice` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `segments` ADD `sw_dismiss` integer DEFAULT false NOT NULL;