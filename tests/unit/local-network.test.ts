// @vitest-environment node
import { describe, expect, it } from "vitest";
import { loopbackDockerArgs } from "../../scripts/loopback-docker-args.mjs";

describe("local Docker port isolation", () => {
  it.each(["-p", "--publish"])("adds explicit IPv4 loopback to %s mappings", (flag) => {
    expect(loopbackDockerArgs(["create", flag, "55322:5432", flag, "55321:8000/tcp", "image"]))
      .toEqual(["create", flag, "127.0.0.1:55322:5432", flag, "127.0.0.1:55321:8000/tcp", "image"]);
  });
  it("handles attached arguments and explicit loopback without mutation", () => {
    const args = ["container", "create", "-p55322:5432", "--publish=55321:8000", "-p", "127.0.0.1:55324:8025", "image"];
    expect(loopbackDockerArgs(args)).toEqual(["container", "create", "-p127.0.0.1:55322:5432", "--publish=127.0.0.1:55321:8000", "-p", "127.0.0.1:55324:8025", "image"]);
    expect(args[2]).toBe("-p55322:5432");
  });
  it.each(["0.0.0.0:55322:5432", "[::]:55322:5432", "192.168.1.2:55322:5432", "5432", ""])("rejects unsafe/ambiguous publication %s", (mapping) => {
    expect(() => loopbackDockerArgs(["create", "-p", mapping, "image"])).toThrow();
  });
  it.each([["--network", "host"], ["--network=host"], ["--net", "host"], ["--net=host"], ["-P"], ["-P=true"], ["--publish-all"], ["--publish-all=true"]])("rejects bypass %j", (...flags) => {
    expect(() => loopbackDockerArgs(["run", ...flags, "image"])).toThrow();
  });
  it("leaves non-creation Docker commands unchanged", () => {
    expect(loopbackDockerArgs(["inspect", "container"])).toEqual(["inspect", "container"]);
  });
});
