-- The design replaced the 768P/2K output presets with 360P/480P/720P plus a custom MP budget.
UPDATE `videos` SET `res` = '720P' WHERE `res` NOT IN ('360P', '480P', '720P') AND `res` NOT LIKE '%MP';
