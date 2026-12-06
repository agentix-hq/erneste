import { expect, test, spyOn } from "bun:test";
import {
  AcpClient,
  DockerExecAcpTransport,
  SubprocessAcpTransport,
} from "../src/acp-client";

test("pending and subsequent requests reject when subprocess exits", async () => {
  const client = new AcpClient(
    new SubprocessAcpTransport([
      "bun",
      "-e",
      "setTimeout(() => process.exit(7), 20)",
    ]),
  );
  const first = client.request("one", {});
  const second = client.request("two", {});
  const results = await Promise.allSettled([first, second]);
  expect(
    results.every(
      (r) =>
        r.status === "rejected" && /exited with code 7/.test(String(r.reason)),
    ),
  ).toBe(true);
  await expect(client.request("three", {})).rejects.toThrow(
    "exited with code 7",
  );
});

test("Docker transport invokes docker exec with argument boundaries", async () => {
  const original = Bun.spawn;
  const spy = spyOn(Bun, "spawn").mockImplementation(((args: string[]) => {
    expect(args).toEqual([
      "docker",
      "exec",
      "-i",
      "container",
      "opencode",
      "acp",
    ]);
    return original(["bun", "-e", "process.exit(0)"], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "inherit",
    });
  }) as typeof Bun.spawn);
  try {
    const transport = new DockerExecAcpTransport("container", [
      "opencode",
      "acp",
    ]);
    transport.close();
  } finally {
    spy.mockRestore();
  }
});
