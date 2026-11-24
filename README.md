# ExhibitVision

Expo React Native app for ExhibitVision customer counting and stall analytics.

## Run locally

```sh
npm install
npm start
```

Open the project in Expo Go, or run `npm run android` / `npm run ios` for a native simulator. iOS simulator builds require macOS.

The app connects to `https://api.exhibitnow.world` by default. To use another API instance, set `EXPO_PUBLIC_API_URL` before starting Expo.

The API contract is documented in the [ExhibitVision Swagger UI](https://api.exhibitnow.world/docs).

## App features

- Sign in with an ExhibitVision account; session tokens are stored using Expo SecureStore on native devices.
- The login screen defaults to the superadmin email; role shortcuts select either account. Passwords are entered by the user and are not embedded in the app.
- Customer digital pocket with saved brand cards, personal notes and downloadable vCards; superadmin customer account management.
- Venue-wide metrics, unique visitors and busiest stalls for superadmins.
- Stall occupancy, unique visitors, traffic charts, camera status and recent events for stall owners.
- Live camera status, IP, heartbeat and latest-frame previews; searchable, filterable image gallery with superadmin deletion.
- Superadmin stall, user and camera management, camera setup/config sharing, and API health checks.
- CSV traffic exports shared from the app.
- Manual entry/exit counts and a confirmation-protected occupancy reset.
- Dashboard refresh on pull-down and every 30 seconds.

ESP32 frame ingestion and raw file uploads are device workflows and are not initiated by the mobile app.
