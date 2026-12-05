// Run using @decode-events. Example for an API returning an array of encoded events.
return json.events.map(event => ({ ...event, payload: tryJSON(base64(event.payload)) }));
