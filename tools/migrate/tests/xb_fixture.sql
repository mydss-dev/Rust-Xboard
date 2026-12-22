CREATE TABLE `v2_server_route` (
  `id` int NOT NULL,
  `remarks` varchar(255) NOT NULL,
  `match` text,
  `action` varchar(32) NOT NULL,
  `action_value` varchar(255) DEFAULT NULL,
  `exit_node_id` bigint unsigned DEFAULT NULL,
  `exit_user_id` bigint unsigned DEFAULT NULL,
  `created_at` int NOT NULL,
  `updated_at` int NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;
INSERT INTO `v2_server_route` VALUES
(3,'control','["example.org"]','direct',NULL,NULL,NULL,1700000000,1700000000),
(2,'exit','["example.org"]','proxy_node',NULL,88,91,1700000000,1700000000),
(1,'relay','["example.org"]','proxy_relay',NULL,88,NULL,1700000000,1700000000);
CREATE TABLE `identity_relay_user_usage` (
  `node_id` bigint unsigned NOT NULL,
  `session_id` char(36) NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `u` bigint unsigned NOT NULL,
  `d` bigint unsigned NOT NULL,
  PRIMARY KEY (`node_id`,`session_id`,`user_id`)
) ENGINE=InnoDB;
INSERT INTO `identity_relay_user_usage` VALUES (88,'e2406f00-d0ce-4080-92d9-080293fcd867',91,300,600);
CREATE TABLE `v2_server_group` (
  `id` text,
  `name` text
) ENGINE=InnoDB;
INSERT INTO `v2_server_group` VALUES (7,'test');
CREATE TABLE `v2_plan` (
  `id` text,
  `name` text,
  `group_id` text,
  `transfer_enable` text,
  `month_price` text
) ENGINE=InnoDB;
INSERT INTO `v2_plan` VALUES (9,'Plan',7,100,990);
CREATE TABLE `v2_user` (
  `id` text,
  `email` text,
  `password` text,
  `uuid` text,
  `token` text,
  `group_id` text,
  `plan_id` text,
  `transfer_enable` text,
  `balance` text,
  `u` text,
  `d` text
) ENGINE=InnoDB;
INSERT INTO `v2_user` VALUES (91,'xb@example.org','disabled','550e8400-e29b-41d4-a716-446655440000','fixture-token',7,9,100000,1500,0,0);
CREATE TABLE `v2_server_machine` (
  `id` text,
  `name` text,
  `token` text,
  `is_active` text,
  `agent_version` text,
  `upgrade_capable` text
) ENGINE=InnoDB;
INSERT INTO `v2_server_machine` VALUES (1,'test','machine-test',1,'v1.0.0',1);
CREATE TABLE `v2_server` (
  `id` text,
  `name` text,
  `type` text,
  `host` text,
  `port` text,
  `server_port` text,
  `machine_id` text,
  `group_ids` text,
  `route_ids` text,
  `relay_port` text,
  `rate` text,
  `enabled` text,
  `show` text
) ENGINE=InnoDB;
INSERT INTO `v2_server` VALUES (77,'src','vless','src.example.org','443',443,1,'[7]','[1,2]',NULL,'1',1,1),
(99,'fixed','vless','fixed.example.org','1443',1443,1,'[7]','[]',NULL,'1',1,1),
(88,'exit','vless','exit.example.org','8443',8443,1,'[7]','[]',8765,'2',1,1);
CREATE TABLE `v2_order` (
  `id` text,
  `user_id` text,
  `plan_id` text,
  `type` text,
  `period` text,
  `trade_no` text,
  `total_amount` text,
  `status` text,
  `coupon_use_reserved` text
) ENGINE=InnoDB;
INSERT INTO `v2_order` VALUES (90,91,9,1,'monthly','xb-import',990,0,1);
CREATE TABLE `v2_subscribe_templates` (
  `id` text,
  `name` text,
  `content` text,
  `active_custom_id` text
) ENGINE=InnoDB;
INSERT INTO `v2_subscribe_templates` VALUES (31,'stash','proxies: []',32);
CREATE TABLE `v2_custom_subscribe_templates` (
  `id` text,
  `client` text,
  `label` text,
  `content` text
) ENGINE=InnoDB;
INSERT INTO `v2_custom_subscribe_templates` VALUES (32,'stash','fixture','proxies: []');
