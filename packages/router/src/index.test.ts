import { describe, expect, it } from "vitest";
import { createFileRoutes, routeSegmentToPath, type FileRouteComponent } from "./index";

const Component: FileRouteComponent = () => null;

describe("createFileRoutes", () => {
  it("keeps the existing file routing conventions", () => {
    const routes = createFileRoutes({
      pages: {
        "/src/pages/index.tsx": { default: Component },
        "/src/pages/users/index.tsx": { default: Component },
        "/src/pages/users/[id]/index.tsx": { default: Component },
        "/src/pages/users/components/card/index.tsx": { default: Component },
      },
      layouts: {
        "/src/pages/layout.tsx": { default: Component },
        "/src/pages/users/layout.tsx": { default: Component },
      },
      notFounds: {
        "/src/pages/users/404.tsx": { default: Component },
      },
      settings: {
        "/src/pages/users/[id]/settings.tsx": {
          default: {
            title: "用户详情",
          },
        },
      },
    });

    expect(routes).toHaveLength(1);
    expect(routes[0]?.path).toBe("");
    expect(routes[0]?.children?.map((route) => route.path)).toEqual(["users", undefined]);

    const usersRoute = routes[0]?.children?.[0];
    expect(usersRoute?.children?.map((route) => route.path)).toEqual([":id", undefined, "*"]);
  });

  it("converts dynamic route segments", () => {
    expect(routeSegmentToPath("[id]")).toBe(":id");
    expect(routeSegmentToPath("[teamId]-[userId]")).toBe(":teamId-:userId");
  });
});
