import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";

const info = spawnSync("docker", ["info"], { encoding: "utf8" });
const available = info.status === 0;
if (!available)
  console.warn("Docker smoke test skipped: Docker daemon is unavailable.");

(available ? test : test.skip)("Docker creates an internal network", () => {
  const name = `erneste-smoke-internal-${process.pid}`;
  const create = spawnSync(
    "docker",
    ["network", "create", "--internal", name],
    { encoding: "utf8" },
  );
  expect(create.status, create.stderr).toBe(0);
  try {
    const inspect = spawnSync("docker", ["network", "inspect", name], {
      encoding: "utf8",
    });
    expect(inspect.status, inspect.stderr).toBe(0);
    expect(JSON.parse(inspect.stdout)[0].Internal).toBe(true);
    const images = spawnSync(
      "docker",
      ["images", "--format", "{{.Repository}}:{{.Tag}}"],
      { encoding: "utf8" },
    );
    const image = images.stdout
      .split("\n")
      .find((line) => /^(alpine|busybox):/.test(line));
    if (image) {
      const probe = spawnSync(
        "docker",
        [
          "run",
          "--rm",
          "--network",
          name,
          image,
          "sh",
          "-c",
          "wget -T 3 -q -O /dev/null http://1.1.1.1",
        ],
        { encoding: "utf8", timeout: 10000 },
      );
      expect(probe.error).toBeUndefined();
      expect(probe.status).not.toBe(0);
    }
  } finally {
    const cleanup = spawnSync("docker", ["network", "rm", name], {
      encoding: "utf8",
    });
    expect(cleanup.status, cleanup.stderr).toBe(0);
  }
}, 30000);
