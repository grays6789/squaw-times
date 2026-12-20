CREATE TABLE `ski_totals` (
	`day` text NOT NULL,
	`spot` text NOT NULL,
	`total` integer NOT NULL,
	`hours` text NOT NULL,
	PRIMARY KEY(`day`, `spot`)
);
--> statement-breakpoint
CREATE TABLE `ski_visits` (
	`day` text NOT NULL,
	`person` text NOT NULL,
	`spot` text NOT NULL,
	`mask` integer NOT NULL,
	PRIMARY KEY(`day`, `person`, `spot`)
);
--> statement-breakpoint
CREATE TABLE `ski_waits` (
	`day` text NOT NULL,
	`person` text NOT NULL,
	`lift` text NOT NULL,
	`method` text NOT NULL,
	`lane` text NOT NULL,
	`boarded` integer NOT NULL,
	`seconds` integer NOT NULL,
	PRIMARY KEY(`day`, `person`, `lift`, `method`)
);
--> statement-breakpoint
CREATE INDEX `ski_recent_waits` ON `ski_waits` (`day`,`boarded`);