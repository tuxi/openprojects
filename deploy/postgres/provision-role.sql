\getenv app_role OBJC_DB_ROLE
\getenv app_password OBJC_DB_PASSWORD
\getenv app_database POSTGRES_DB

CREATE ROLE :"app_role" LOGIN PASSWORD :'app_password'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
ALTER DATABASE :"app_database" OWNER TO :"app_role";
REVOKE CONNECT ON DATABASE :"app_database" FROM PUBLIC;
