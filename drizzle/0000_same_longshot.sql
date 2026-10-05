CREATE TABLE `exports` (
	`id` text PRIMARY KEY NOT NULL,
	`video_id` text NOT NULL,
	`status` text NOT NULL,
	`progress` real DEFAULT 0 NOT NULL,
	`file` text,
	`error` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`target_id` text NOT NULL,
	`prompt_id` text NOT NULL,
	`status` text NOT NULL,
	`progress` real DEFAULT 0 NOT NULL,
	`sampler_node` text,
	`workflow_name` text NOT NULL,
	`label` text NOT NULL,
	`where_label` text NOT NULL,
	`remote_inputs` text NOT NULL,
	`meta` text NOT NULL,
	`error` text,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer
);
--> statement-breakpoint
CREATE TABLE `packs` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `resources` (
	`id` text PRIMARY KEY NOT NULL,
	`pack_id` text NOT NULL,
	`type` text NOT NULL,
	`source` text NOT NULL,
	`name` text NOT NULL,
	`file` text,
	`thumb` text,
	`width` integer,
	`height` integer,
	`duration_sec` real,
	`status` text NOT NULL,
	`meta` text NOT NULL,
	`job_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`pack_id`) REFERENCES `packs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `segments` (
	`id` text PRIMARY KEY NOT NULL,
	`video_id` text NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`mode` text NOT NULL,
	`model` text NOT NULL,
	`duration_sec` integer NOT NULL,
	`prompt` text DEFAULT '' NOT NULL,
	`rewrite` text,
	`first_res` text,
	`last_res` text,
	`refs` text NOT NULL,
	`status` text NOT NULL,
	`stopped` integer DEFAULT false NOT NULL,
	`output_file` text,
	`thumb` text,
	`gen_ratio` text,
	`gen_res` text,
	`gen_dims` text,
	`error` text,
	`job_id` text,
	`seed` integer,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `video_packs` (
	`video_id` text NOT NULL,
	`pack_id` text NOT NULL,
	PRIMARY KEY(`video_id`, `pack_id`),
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`pack_id`) REFERENCES `packs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `videos` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`ratio` text NOT NULL,
	`res` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `voices` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`lang` text NOT NULL,
	`ref_file` text NOT NULL,
	`ref_text` text NOT NULL,
	`duration_sec` real NOT NULL,
	`peaks` text NOT NULL,
	`uses` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
