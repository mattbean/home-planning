import { defineRailway, github, project, service } from "railway/iac";

// Roomy is a static Vite site: Railpack builds it and serves dist/ with Caddy
// (see ../Caddyfile.template). Don't set a start command or add a "start"
// script to package.json: either one turns off Railpack's static-site mode.
//
// Railway doesn't read this file on deploy, so run `railway config plan` and
// then `railway config apply` after changing it.
export default defineRailway(() => {
  const roomy = service("roomy", {
    // Deploy every push to main once CI passes.
    source: github("mattbean/home-planning", { branch: "main", checkSuites: true }),
    build: { builder: "RAILPACK" },
    healthcheck: "/health",
    healthcheckTimeout: 60,
    // Restarts use Railway's default policy: on failure, up to 10 retries.
    replicas: { "us-west2": 1 },
    env: { PORT: "8080" },
    networking: {
      serviceDomains: { "roomy-production-fdc4.up.railway.app": { port: 8080 } },
    },
  });

  return project("home-planning", {
    resources: [roomy],
  });
});
