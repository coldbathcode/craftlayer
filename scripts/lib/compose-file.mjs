// Docker Compose merges docker-compose.override.yml from the project directory when
// neither -f nor COMPOSE_FILE names the files, and it honours COMPOSE_* settings
// inherited from the caller's shell. A disposable test project must be built from
// the checked-in file only: an untracked override naming another installation's
// volumes or containers would otherwise join the project, and the test's
// `compose down --volumes` would remove them.

/** The caller's environment without COMPOSE_* settings, pinned to docker-compose.yml. */
export function checkedInComposeEnv(base, root) {
  return {
    ...Object.fromEntries(
      Object.entries(base).filter(([key]) => !key.startsWith("COMPOSE_")),
    ),
    COMPOSE_FILE: `${root}/docker-compose.yml`,
  };
}
