import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// Resolve the copy Express actually uses, including any future nested install.
const require = createRequire(import.meta.url);
const expressRequire = createRequire(require.resolve("express"));
const proxyaddr = expressRequire("proxy-addr");

test("IPv6 trust subnets do not trust arbitrary IPv4 clients", () => {
  for (const subnet of ["::ffff:10.0.0.0/8", "::/1"]) {
    const trust = proxyaddr.compile(subnet);
    assert.equal(trust("203.0.113.1"), false, subnet);
    const req = {
      socket: { remoteAddress: "203.0.113.1" },
      headers: { "x-forwarded-for": "192.0.2.1" },
    };
    assert.equal(proxyaddr(req, trust), "203.0.113.1", subnet);
  }
});

test("valid IPv4 and mapped IPv6 proxy subnets preserve trusted forwarding", () => {
  for (const subnet of ["10.0.0.0/8", "::ffff:10.0.0.0/104"]) {
    const trust = proxyaddr.compile(subnet);
    assert.equal(trust("10.1.2.3"), true, subnet);
    assert.equal(trust("203.0.113.1"), false, subnet);
    const req = {
      socket: { remoteAddress: "10.1.2.3" },
      headers: { "x-forwarded-for": "192.0.2.1" },
    };
    assert.equal(proxyaddr(req, trust), "192.0.2.1", subnet);
  }
});
