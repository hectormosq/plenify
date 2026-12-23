const defaultCategory = "prototype-default";

export function GET() {
  return Response.json({
    data: { categories: { [defaultCategory]: { name: "default", color: "#651fff" } }, defaultCategory },
  });
}
