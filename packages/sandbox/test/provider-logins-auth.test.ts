import { describe, expect, test } from "bun:test";
import {
  HarnessAuth,
  PROVIDER_LOGIN_HARNESSES,
  type CommandRunner,
  type ProviderLoginHarness,
} from "../src/index";

function createMockRunner(
  handler: (cmd: string[]) => Promise<{ exitCode: number; stdout: string; stderr: string }> | { exitCode: number; stdout: string; stderr: string },
): { runner: CommandRunner; calls: string[][] } {
  const calls: string[][] = [];
  const runner: CommandRunner = {
    async run(cmd: string[]) {
      calls.push(cmd);
      return handler(cmd);
    },
  };
  return { runner, calls };
}

describe("Provider Login Auth (FX, Pi, OpenCode)", () => {
  test("exports PROVIDER_LOGIN_HARNESSES for fx, pi, and opencode", () => {
    expect(PROVIDER_LOGIN_HARNESSES).toEqual(["fx", "pi", "opencode"]);
  });

  describe("checkProviderLoginStatus", () => {
    test("api_key returns connected when hasSecret is true and disconnected when false", async () => {
      const { runner, calls } = createMockRunner(() => ({
        exitCode: 0,
        stdout: "",
        stderr: "",
      }));
      const auth = new HarnessAuth(runner);

      for (const harness of PROVIDER_LOGIN_HARNESSES) {
        const connected = await auth.checkProviderLoginStatus(harness, {
          provider: "openai",
          authKind: "api_key",
          hasSecret: true,
        });
        expect(connected.status).toBe("connected");

        const disconnected = await auth.checkProviderLoginStatus(harness, {
          provider: "openai",
          authKind: "api_key",
          hasSecret: false,
        });
        expect(disconnected.status).toBe("disconnected");
      }

      // Does not require Docker daemon to be running for api_key status checks
      expect(calls.length).toBe(0);
    });

    test("fx oauth_native returns disconnected with clear message", async () => {
      const { runner, calls } = createMockRunner(() => ({
        exitCode: 0,
        stdout: "",
        stderr: "",
      }));
      const auth = new HarnessAuth(runner);
      const res = await auth.checkProviderLoginStatus("fx", {
        provider: "openai",
        authKind: "oauth_native",
        hasSecret: false,
      });
      expect(res.status).toBe("disconnected");
      expect(res.message).toMatch(/API key/i);
      expect(calls.length).toBe(0);
    });

    test("opencode oauth_native handles connected, expired, disconnected, and error states", async () => {
      const connectedMock = createMockRunner(() => ({
        exitCode: 0,
        stdout: "Logged in as user@example.com\nOPENCODE_CREDS_PRESENT\n",
        stderr: "",
      }));
      const authConnected = new HarnessAuth(connectedMock.runner);
      const resConnected = await authConnected.checkProviderLoginStatus("opencode", {
        provider: "anthropic",
        authKind: "oauth_native",
        hasSecret: false,
        connectionId: "opencode-main",
      });
      expect(resConnected.status).toBe("connected");
      expect(connectedMock.calls[0]).toContain("erneste-opencode-main");

      const expiredMock = createMockRunner(() => ({
        exitCode: 0,
        stdout: "Token expired, please re-authenticate",
        stderr: "",
      }));
      const resExpired = await new HarnessAuth(expiredMock.runner).checkProviderLoginStatus(
        "opencode",
        { provider: "anthropic", authKind: "oauth_native", hasSecret: false },
      );
      expect(resExpired.status).toBe("expired");

      const disconnectedMock = createMockRunner(() => ({
        exitCode: 0,
        stdout: "Not logged in",
        stderr: "",
      }));
      const resDisconnected = await new HarnessAuth(
        disconnectedMock.runner,
      ).checkProviderLoginStatus("opencode", {
        provider: "anthropic",
        authKind: "oauth_native",
        hasSecret: false,
      });
      expect(resDisconnected.status).toBe("disconnected");

      const errorMock = createMockRunner(() => ({
        exitCode: 1,
        stdout: "",
        stderr: "Error: No such container: erneste-opencode",
      }));
      const resError = await new HarnessAuth(errorMock.runner).checkProviderLoginStatus(
        "opencode",
        { provider: "anthropic", authKind: "oauth_native", hasSecret: false },
      );
      expect(resError.status).toBe("error");
    });

    test("pi oauth_native checks /home/agent/.pi/auth.json and handles connected/disconnected/error", async () => {
      const connectedMock = createMockRunner(() => ({
        exitCode: 0,
        stdout: "Authenticated (Pi sandbox)\n",
        stderr: "",
      }));
      const resConnected = await new HarnessAuth(connectedMock.runner).checkProviderLoginStatus(
        "pi",
        { provider: "anthropic", authKind: "oauth_native", hasSecret: false },
      );
      expect(resConnected.status).toBe("connected");
      expect(connectedMock.calls[0].join(" ")).toContain("/home/agent/.pi/auth.json");

      const disconnectedMock = createMockRunner(() => ({
        exitCode: 0,
        stdout: "Not logged in\n",
        stderr: "",
      }));
      const resDisconnected = await new HarnessAuth(
        disconnectedMock.runner,
      ).checkProviderLoginStatus("pi", {
        provider: "anthropic",
        authKind: "oauth_native",
        hasSecret: false,
      });
      expect(resDisconnected.status).toBe("disconnected");

      const errorMock = createMockRunner(() => ({
        exitCode: 125,
        stdout: "",
        stderr: "Cannot connect to the Docker daemon",
      }));
      const resError = await new HarnessAuth(errorMock.runner).checkProviderLoginStatus("pi", {
        provider: "anthropic",
        authKind: "oauth_native",
        hasSecret: false,
      });
      expect(resError.status).toBe("error");
    });
  });

  describe("connectProviderLogin", () => {
    test("api_key applies secret in-container and never leaks secret in returned message", async () => {
      const secret = "sk-super-secret-value-123456";
      const harnesses: ProviderLoginHarness[] = ["fx", "pi", "opencode"];

      for (const harness of harnesses) {
        const { runner, calls } = createMockRunner(() => ({
          exitCode: 0,
          stdout: `configured ${secret}`,
          stderr: "",
        }));
        const auth = new HarnessAuth(runner);
        const res = await auth.connectProviderLogin(harness, {
          provider: "openai",
          authKind: "api_key",
          apiKey: secret,
        });
        expect(res.status).toBe("connected");
        expect(res.started).toBe(true);
        expect(res.message).not.toContain(secret);
        expect(calls.length).toBe(1);
        expect(calls[0][0]).toBe("docker");
        expect(calls[0][1]).toBe("exec");
      }
    });

    test("api_key redacts secret even when docker command fails", async () => {
      const secret = "sk-leak-check-987654";
      const { runner } = createMockRunner(() => ({
        exitCode: 1,
        stdout: "",
        stderr: `permission denied while writing ${secret}`,
      }));
      const auth = new HarnessAuth(runner);
      const res = await auth.connectProviderLogin("pi", {
        provider: "anthropic",
        authKind: "api_key",
        apiKey: secret,
      });
      expect(res.status).toBe("error");
      expect(res.started).toBe(false);
      expect(res.message).not.toContain(secret);
      expect(res.message).toContain("[REDACTED]");
    });

    test("api_key returns connected gracefully when Docker container is unavailable", async () => {
      const secret = "sk-offline-test-key";
      const { runner } = createMockRunner(() => ({
        exitCode: 1,
        stdout: "",
        stderr: "Error response from daemon: No such container: erneste-fx",
      }));
      const auth = new HarnessAuth(runner);
      const res = await auth.connectProviderLogin("fx", {
        provider: "openai",
        authKind: "api_key",
        apiKey: secret,
      });
      expect(res.status).toBe("connected");
      expect(res.started).toBe(true);
      expect(res.message).not.toContain(secret);
    });

    test("api_key rejects missing apiKey", async () => {
      const { runner, calls } = createMockRunner(() => ({
        exitCode: 0,
        stdout: "",
        stderr: "",
      }));
      const auth = new HarnessAuth(runner);
      const res = await auth.connectProviderLogin("fx", {
        provider: "openai",
        authKind: "api_key",
      });
      expect(res.status).toBe("disconnected");
      expect(res.started).toBe(false);
      expect(calls.length).toBe(0);
    });

    test("oauth_native runs official in-container login for opencode and pi and parses URL", async () => {
      const opencodeMock = createMockRunner(() => ({
        exitCode: 0,
        stdout: "Open https://opencode.ai/auth/device?code=ABCD-1234 to complete sign-in.",
        stderr: "",
      }));
      const ocRes = await new HarnessAuth(opencodeMock.runner).connectProviderLogin("opencode", {
        provider: "anthropic",
        authKind: "oauth_native",
        connectionId: "oc-1",
      });
      expect(ocRes.status).toBe("connected");
      expect(ocRes.started).toBe(true);
      expect(ocRes.url).toBe("https://opencode.ai/auth/device?code=ABCD-1234");
      expect(opencodeMock.calls[0]).toEqual([
        "docker",
        "exec",
        "-i",
        "erneste-oc-1",
        "opencode",
        "auth",
        "login",
      ]);

      const piMock = createMockRunner(() => ({
        exitCode: 0,
        stdout: "",
        stderr: "Visit https://pi.dev/login?session=xyz to authenticate.",
      }));
      const piRes = await new HarnessAuth(piMock.runner).connectProviderLogin("pi", {
        provider: "openai",
        authKind: "oauth_native",
      });
      expect(piRes.status).toBe("connected");
      expect(piRes.started).toBe(true);
      expect(piRes.url).toBe("https://pi.dev/login?session=xyz");
      expect(piMock.calls[0]).toEqual([
        "docker",
        "exec",
        "-i",
        "erneste-pi",
        "pi",
        "login",
      ]);
    });

    test("oauth_native rejects fx with clear message and does not invoke docker", async () => {
      const { runner, calls } = createMockRunner(() => ({
        exitCode: 0,
        stdout: "",
        stderr: "",
      }));
      const res = await new HarnessAuth(runner).connectProviderLogin("fx", {
        provider: "openai",
        authKind: "oauth_native",
      });
      expect(res.status).toBe("disconnected");
      expect(res.started).toBe(false);
      expect(res.message).toMatch(/API key/i);
      expect(calls.length).toBe(0);
    });

    test("pi api_key passes PI_PROVIDER and PI_BASE_URL and writes providers map in auth.json", async () => {
      const secret = "sk-custom-endpoint-key";
      const { runner, calls } = createMockRunner(() => ({
        exitCode: 0,
        stdout: "",
        stderr: "",
      }));
      const res = await new HarnessAuth(runner).connectProviderLogin("pi", {
        provider: "my-local-llm",
        authKind: "api_key",
        apiKey: secret,
        baseUrl: "http://192.168.1.50:11434/v1",
      });
      expect(res.status).toBe("connected");
      expect(res.started).toBe(true);
      expect(res.message).not.toContain(secret);
      expect(calls.length).toBe(1);
      expect(calls[0]).toContain("PI_PROVIDER=my-local-llm");
      expect(calls[0]).toContain("PI_BASE_URL=http://192.168.1.50:11434/v1");
      expect(calls[0].join(" ")).toContain("/home/agent/.pi/auth.json");
      expect(calls[0].join(" ")).toContain("data.providers=providers");
    });
  });
});
