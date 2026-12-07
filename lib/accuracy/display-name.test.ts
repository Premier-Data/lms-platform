import { describe, expect, it } from "vitest";
import { displayNameMap, pickDisplayName } from "./display-name";

const ID = "12345678-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("pickDisplayName", () => {
  it("uses the trimmed full name", () => {
    expect(pickDisplayName({ fullName: "  Jo Smith ", email: "j@x.com", userId: ID })).toBe("Jo Smith");
  });
  it("falls back to the email when the name is null", () => {
    expect(pickDisplayName({ fullName: null, email: "j@x.com", userId: ID })).toBe("j@x.com");
  });
  it("falls back to Learner xxxxxxxx when there is neither", () => {
    expect(pickDisplayName({ fullName: null, email: null, userId: ID })).toBe("Learner 12345678");
  });
  it("treats a whitespace name as empty", () => {
    expect(pickDisplayName({ fullName: "   ", email: null, userId: ID })).toBe("Learner 12345678");
    expect(pickDisplayName({ fullName: "   ", email: "a@b.c", userId: ID })).toBe("a@b.c");
  });
});

function fakeAdmin(profiles: Record<string, string | null>, emails: Record<string, string>) {
  const calls = { getUserById: 0, listUsers: 0 };
  const admin = {
    from: () => ({
      select: () => ({
        in: async (_c: string, ids: string[]) => ({
          data: ids.filter((i) => i in profiles).map((i) => ({ id: i, full_name: profiles[i] })),
        }),
      }),
    }),
    auth: {
      admin: {
        getUserById: async (id: string) => {
          calls.getUserById += 1;
          return { data: { user: { email: emails[id] ?? null } }, error: null };
        },
        listUsers: async () => {
          calls.listUsers += 1;
          return { data: { users: Object.entries(emails).map(([id, email]) => ({ id, email })) }, error: null };
        },
      },
    },
  };
  return { admin: admin as never, calls };
}

describe("displayNameMap", () => {
  it("uses getUserById for 50 ids or fewer and never listUsers", async () => {
    const { admin, calls } = fakeAdmin({ a: "Ann", b: null }, { b: "b@x.com" });
    const m = await displayNameMap(admin, ["a", "b", "c"]);
    expect(m.get("a")).toBe("Ann");
    expect(m.get("b")).toBe("b@x.com");
    expect(m.get("c")).toBe("Learner c");
    expect(calls.listUsers).toBe(0);
    expect(calls.getUserById).toBe(2);
  });
  it("uses listUsers above 50 ids", async () => {
    const ids = Array.from({ length: 60 }, (_, i) => `u${i}`);
    const emails = Object.fromEntries(ids.map((i) => [i, `${i}@x.com`]));
    const { admin, calls } = fakeAdmin({}, emails);
    const m = await displayNameMap(admin, ids);
    expect(m.get("u7")).toBe("u7@x.com");
    expect(calls.getUserById).toBe(0);
    expect(calls.listUsers).toBe(1);
  });
});