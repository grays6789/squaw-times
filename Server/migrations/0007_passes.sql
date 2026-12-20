CREATE TABLE `ski_pass_totals` (
	`day` text NOT NULL,
	`spot` text NOT NULL,
	`total` integer NOT NULL,
	`hours` text NOT NULL,
	PRIMARY KEY(`day`, `spot`)
);
--> statement-breakpoint
CREATE TABLE `ski_passes` (
	`day` text NOT NULL,
	`person` text NOT NULL,
	`recording` text NOT NULL,
	`spot` text NOT NULL,
	`hour` integer NOT NULL,
	`passes` integer NOT NULL,
	PRIMARY KEY(`day`, `person`, `recording`, `spot`, `hour`)
);
