CREATE TABLE `diagnoses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`weed_id` integer NOT NULL,
	`soil_id` integer NOT NULL,
	`vegetable_id` integer NOT NULL,
	`image_key` text,
	`result` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`weed_id`) REFERENCES `weeds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`soil_id`) REFERENCES `soils`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`vegetable_id`) REFERENCES `vegetables`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `index_diagnoses_on_user_id` ON `diagnoses` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `diagnosis_attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `index_diagnosis_attempts_on_user_id` ON `diagnosis_attempts` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `feedbacks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`diagnosis_id` integer NOT NULL,
	`feedback_text` text NOT NULL,
	`rating` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`diagnosis_id`) REFERENCES `diagnoses`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `index_feedbacks_on_diagnosis_id` ON `feedbacks` (`diagnosis_id`);--> statement-breakpoint
CREATE TABLE `soils` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`pH_level` integer NOT NULL,
	`drainage` integer NOT NULL,
	`fertility` integer NOT NULL,
	`description` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_soils_on_levels` ON `soils` (`pH_level`,`drainage`,`fertility`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`role` integer DEFAULT 0 NOT NULL,
	`email` text NOT NULL,
	`encrypted_password` text NOT NULL,
	`reset_password_token` text,
	`reset_password_sent_at` text,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_users_on_active_email` ON `users` (`email`) WHERE "users"."deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `vegetables` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`season` integer NOT NULL,
	`region` text NOT NULL,
	`difficulty` integer NOT NULL,
	`description` text NOT NULL,
	`image_url` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_vegetables_on_name` ON `vegetables` (`name`);--> statement-breakpoint
CREATE TABLE `weeds` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`scientific_name` text NOT NULL,
	`image_url` text NOT NULL,
	`description` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_weeds_on_name` ON `weeds` (`name`);