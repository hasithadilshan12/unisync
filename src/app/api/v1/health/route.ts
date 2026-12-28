export function GET() {
  return Response.json({
    status: "ok",
    service: "unisync",
    time: new Date().toISOString(),
  });
}
