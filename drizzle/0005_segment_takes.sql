CREATE TABLE `segment_takes` (
	`id` text PRIMARY KEY NOT NULL,
	`segment_id` text NOT NULL,
	`job_id` text,
	`file` text NOT NULL,
	`thumb` text,
	`prompt` text NOT NULL,
	`mode` text NOT NULL,
	`model` text NOT NULL,
	`duration_sec` integer NOT NULL,
	`gen_ratio` text,
	`gen_res` text,
	`gen_dims` text,
	`gen_sig` text,
	`seed` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`segment_id`) REFERENCES `segments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `segments` ADD `take_id` text;--> statement-breakpoint
-- Design v11 历史片段: each segment's current output becomes its first take (v1), timed by the job that produced it.
INSERT INTO `segment_takes` (`id`, `segment_id`, `job_id`, `file`, `thumb`, `prompt`, `mode`, `model`, `duration_sec`, `gen_ratio`, `gen_res`, `gen_dims`, `gen_sig`, `seed`, `created_at`)
SELECT 'tk_' || substr(s.`id`, 4), s.`id`, j.`id`, s.`output_file`, s.`thumb`,
  CASE WHEN json_extract(s.`rewrite`, '$.use') = 'rw' AND trim(coalesce(json_extract(s.`rewrite`, '$.text'), '')) <> '' THEN json_extract(s.`rewrite`, '$.text') ELSE s.`prompt` END,
  s.`mode`, s.`model`, s.`duration_sec`, s.`gen_ratio`, s.`gen_res`, s.`gen_dims`, s.`gen_sig`,
  CASE WHEN j.`id` = s.`job_id` THEN s.`seed` END,
  coalesce(j.`finished_at`, CAST(strftime('%s', 'now') AS integer) * 1000)
FROM `segments` s
LEFT JOIN `jobs` j ON j.`id` = (SELECT `id` FROM `jobs` WHERE `target_id` = s.`id` AND `kind` = 'segment' AND `status` = 'success' ORDER BY `finished_at` DESC LIMIT 1)
WHERE s.`output_file` IS NOT NULL;
--> statement-breakpoint
UPDATE `segments` SET `take_id` = 'tk_' || substr(`id`, 4) WHERE `output_file` IS NOT NULL;
