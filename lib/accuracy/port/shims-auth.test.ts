import { describe, expect, it } from "vitest";
import { toAuthUser } from "./auth-user";
import { toPortViewer } from "./viewer-props";
import { pickDisplayName } from "../display-name";

describe("useAuth shim", () => {
  it("returns exactly the fields the pages read", () => {
    const u = toAuthUser({ id: "u1", isAdmin: false, name: "Ann Lee" });
    expect(u).toEqual({ id: "u1", role: "analyst", username: "Ann Lee", analyst_name: "Ann Lee" });
    expect(Object.keys(u!).sort()).toEqual(["analyst_name", "id", "role", "username"]);
  });
  it("admins get the admin role, anonymous gets no user", () => {
    expect(toAuthUser({ id: "a", isAdmin: true, name: "Ada" })!.role).toBe("admin");
    expect(toAuthUser(null)).toBeNull();
  });
  it("a learner with a null name gets the same name the server puts in analyst_name", () => {
    const serverName = pickDisplayName({ fullName: null, email: "lee@x.com", userId: "u1" });
    const viewer = toPortViewer({ userId: "u1", isAdmin: false, fullName: serverName, email: "lee@x.com" });
    const u = toAuthUser(viewer);
    expect(u!.analyst_name.toLowerCase()).toBe(serverName.toLowerCase());
    expect(u!.username).toBe(serverName);
  });
  it("toPortViewer maps null to null", () => {
    expect(toPortViewer(null)).toBeNull();
  });
});
