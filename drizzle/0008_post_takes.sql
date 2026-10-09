ALTER TABLE `segment_takes` ADD `post` text;--> statement-breakpoint
ALTER TABLE `segment_takes` ADD `source_take_id` text;--> statement-breakpoint
ALTER TABLE `segment_takes` ADD `base_dims` text;--> statement-breakpoint
ALTER TABLE `segments` ADD `gen_post` text;--> statement-breakpoint
ALTER TABLE `segments` ADD `gen_base_dims` text;