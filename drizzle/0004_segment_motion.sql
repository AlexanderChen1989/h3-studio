ALTER TABLE `segments` ADD `motion` integer DEFAULT true NOT NULL;--> statement-breakpoint
-- Design v9: the first segment of a video never connects, so v7-era takes signed with the video-level Motion keep matching.
UPDATE `segments` SET `gen_sig` = 'm0|' || substr(`gen_sig`, instr(`gen_sig`, '|') + 1)
WHERE `gen_sig` LIKE 'm%|%' AND `position` = (SELECT MIN(s2.`position`) FROM `segments` s2 WHERE s2.`video_id` = `segments`.`video_id`);
