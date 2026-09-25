import { bucket, defineRailway, github, project, ref, service } from "railway/iac";

// The website: the web app, the Mac app's download page, and the update feed
// the Mac app checks (server/index.ts, run by `npm start`). Railpack builds it
// with `npm run build`. Release files live in the private "releases" bucket;
// scripts/release.ts uploads them and the site hands out short-lived links.
//
// Railway doesn't read this file on deploy, so run `railway config plan` and
// then `railway config apply` after changing it.
export default defineRailway(() => {
  const releases = bucket("releases", { region: "sjc" });

  const roomy = service("roomy", {
    // Deploy every push to main once CI passes.
    source: github("mattbean/home-planning", { branch: "main", checkSuites: true }),
    build: { builder: "RAILPACK" },
    healthcheck: "/health",
    healthcheckTimeout: 60,
    // Restarts use Railway's default policy: on failure, up to 10 retries.
    replicas: { "us-west2": 1 },
    env: {
      PORT: "8080",
      RELEASES_BUCKET: ref(releases, "BUCKET"),
      RELEASES_ENDPOINT: ref(releases, "ENDPOINT"),
      RELEASES_REGION: ref(releases, "REGION"),
      RELEASES_ACCESS_KEY_ID: ref(releases, "ACCESS_KEY_ID"),
      RELEASES_SECRET_ACCESS_KEY: ref(releases, "SECRET_ACCESS_KEY"),
    },
    networking: {
      serviceDomains: { "roomy-production-fdc4.up.railway.app": { port: 8080 } },
    },
  });

  return project("home-planning", {
    resources: [roomy, releases],
  });
});
