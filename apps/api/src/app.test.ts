import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "./app";

test("health, auth required, validation errors", async () => {
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    const me = await fetch(`${base}/me`);
    assert.equal(me.status, 401);
    assert.match((await me.json()).error, /sign in/i);
    const bad = await fetch(`${base}/auth/code`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "nope" }) });
    assert.equal(bad.status, 400);
  } finally {
    server.close();
  }
});

test("profile photo: upload, show on /me, serve, replace and remove", async () => {
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const json = { "content-type": "application/json" };
  try {
    const email = `avatar-test-${Date.now()}@example.com`;
    const { devCode } = await (await fetch(`${base}/auth/code`, { method: "POST", headers: json, body: JSON.stringify({ email }) })).json();
    const { token } = await (await fetch(`${base}/auth/verify`, { method: "POST", headers: json, body: JSON.stringify({ email, code: devCode }) })).json();
    const auth = { authorization: `Bearer ${token}` };
    const send = (type: string, bytes = 100) => {
      const form = new FormData();
      form.append("photo", new Blob([new Uint8Array(bytes)], { type }), type === "application/pdf" ? "a.pdf" : "me.png");
      return fetch(`${base}/me/avatar`, { method: "POST", headers: auth, body: form });
    };

    assert.equal((await send("application/pdf")).status, 400);
    const up = await send("image/png");
    assert.equal(up.status, 201);
    const { avatarUrl } = await up.json();
    assert.match(avatarUrl, /^\/files\/avatars\//);
    assert.equal((await (await fetch(`${base}/me`, { headers: auth })).json()).user.avatarUrl, avatarUrl);
    assert.equal((await fetch(`${base}${avatarUrl}`, { headers: auth })).status, 200);
    assert.equal((await fetch(`${base}${avatarUrl}`)).status, 401);

    const second = (await (await send("image/png")).json()).avatarUrl;
    assert.notEqual(second, avatarUrl);
    assert.equal((await fetch(`${base}${avatarUrl}`, { headers: auth })).status, 404);

    const del = await fetch(`${base}/me/avatar`, { method: "DELETE", headers: auth });
    assert.equal((await del.json()).avatarUrl, null);
    assert.equal((await (await fetch(`${base}/me`, { headers: auth })).json()).user.avatarUrl, null);
  } finally {
    server.close();
  }
});
