-- name: DeleteAdminSession :exec
DELETE FROM sessions
WHERE id = $1 AND actor_type = 'admin';
