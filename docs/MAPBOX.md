# Mapbox GL JS MVP

The default map remains the local SVG map. Select **地球视图** in the map controls to load the Mapbox GL JS globe. The globe uses the existing summary and weather responses, local administrative GeoJSON, and the current region navigation. Claims are shown as administrative-area fills; the project does not have claim-level coordinates for a point heatmap.

To enable the globe, create a Mapbox public token restricted to the application's approved URLs, then add it to the ignored `.env.local` file:

```dotenv
VITE_MAPBOX_ACCESS_TOKEN=pk.your_restricted_public_token
```

Restart the development server after changing the value. The token is included in browser requests by design, so restrict its allowed URLs and do not commit it. Mapbox attribution remains visible. The server Content Security Policy allows Mapbox subdomains for map resources.

This MVP does not add global claim data or replace the current weather provider. The included commercial dataset remains limited to its approved mainland-China summaries. Before production use, verify Mapbox service availability on target networks, license terms, boundary coordinate alignment, and usage-based pricing.
