-- Recompute denormalized counters from their source tables after a restore or drift incident.
UPDATE auth_users
SET follower_count = (SELECT COUNT(*) FROM follows WHERE follows.following_id = auth_users.id),
    following_count = (SELECT COUNT(*) FROM follows WHERE follows.follower_id = auth_users.id),
    post_count = (SELECT COUNT(*) FROM posts WHERE posts.author_id = auth_users.id);

UPDATE posts
SET like_count = (SELECT COUNT(*) FROM post_likes WHERE post_likes.post_id = posts.id),
    comment_count = (SELECT COUNT(*) FROM comments WHERE comments.post_id = posts.id AND comments.hidden = 0);
