import { expect, test } from "bun:test";
import { startInteractiveLogin } from "../src/pty-login";

test("interactive login streams output and forwards input and cancellation", async () => {
  let command: string[] = [];
  let input = "";
  let killed = false;
  let out!: ReadableStreamDefaultController<Uint8Array>;
  let err!: ReadableStreamDefaultController<Uint8Array>;
  const session = startInteractiveLogin("antigravity", "instance", (args) => {
    command = args;
    return {
      stdin: {
        write: (text) => {
          input += text;
        },
        flush: () => {},
      },
      stdout: new ReadableStream({
        start(c) {
          out = c;
        },
      }),
      stderr: new ReadableStream({
        start(c) {
          err = c;
        },
      }),
      exited: Promise.resolve(0),
      kill: () => {
        killed = true;
      },
    };
  });
  let stdout = "",
    stderr = "";
  session.onStdout((s) => (stdout += s));
  session.onStderr((s) => (stderr += s));
  out.enqueue(new TextEncoder().encode("login"));
  out.close();
  err.enqueue(new TextEncoder().encode("notice"));
  err.close();
  session.writeInput("answer\n");
  session.cancel();
  expect(await session.exit).toBe(0);
  expect(command).toEqual([
    "docker",
    "exec",
    "-i",
    "-e",
    "GODEBUG=http2client=0",
    "instance",
    "agy",
    "acp",
    "--login",
  ]);
  expect([stdout, stderr, input, killed]).toEqual([
    "login",
    "notice",
    "answer\n",
    true,
  ]);
});
