// Runs inside CloudFront on every page request. Plain JavaScript because CloudFront needs it that way.
function handler(event) {
  var request = event.request
  if (request.uri.endsWith("/")) request.uri += "index.html"
  else if (!request.uri.split("/").pop().includes(".")) request.uri += "/index.html"
  return request
}
