// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { saveMaster } from "./save-master";

function client(error: { message: string } | null) {
  const upsert = vi.fn(async () => ({ error }));
  return { upsert, admin: { from: vi.fn(() => ({ upsert })) } as never };
}

describe("saveMaster", () => {
  it("upserts the master row", async () => {
    const c = client(null);
    const r = await saveMaster(c.admin, { itemId: "i1", fileName: "api:s1", json: "{}", userId: "u1" });
    expect(r).toEqual({ ok: true });
    expect(c.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ item_id: "i1", file_name: "api:s1", master_json: "{}", uploaded_by: "u1" })
    );
  });

  it("returns the database error", async () => {
    const c = client({ message: "boom" });
    expect(await saveMaster(c.admin, { itemId: "i1", fileName: "m.json", json: "{}", userId: "u1" })).toEqual({
      ok: false,
      error: "boom",
    });
  });
});