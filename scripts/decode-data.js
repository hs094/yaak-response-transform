// Run using @decode-data. The source response must be JSON with a Base64 data field.
return { ...json, data: tryJSON(base64(json.data)) };
