-- Announcement role placeholders are removed in favor of direct Discord role
-- mentions inserted from the admin message editor. The role-ID singleton is no
-- longer read or written.
DROP TABLE IF EXISTS "AnnouncementSettings";
