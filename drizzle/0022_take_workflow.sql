CREATE TABLE `workflow_graphs` (
	`job_id` text PRIMARY KEY NOT NULL,
	`graph` blob NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `segment_takes` ADD `workflow_name` text;--> statement-breakpoint
ALTER TABLE `segment_takes` ADD `recipe` text;--> statement-breakpoint
ALTER TABLE `segment_takes` ADD `workflow_graph` text;