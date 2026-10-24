ALTER TABLE `segments` ADD `dlg` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `segments` ADD `dlg_res` text;--> statement-breakpoint
ALTER TABLE `videos` ADD `voice_bind` text DEFAULT '{}' NOT NULL;