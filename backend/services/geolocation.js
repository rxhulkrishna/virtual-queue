const EARTH_RADIUS_METERS = 6_371_000
const radians = degrees => degrees * Math.PI / 180

function validCoordinates(point) {
  return Number.isFinite(point?.latitude) && Math.abs(point.latitude) <= 90 &&
    Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180
}

export function validGeofence(policy) {
  return validCoordinates(policy) && Number.isFinite(policy.radiusMeters) &&
    policy.radiusMeters > 0 && policy.radiusMeters <= 10_000
}

export class LocationRequired extends Error {}

export function checkJoinLocation(policy, point) {
  if (!validCoordinates(point) || !Number.isFinite(point.accuracy) || point.accuracy < 0) {
    throw new LocationRequired('Share your location to join here, or ask staff for a walk-in ticket.')
  }

  const latitude = radians(point.latitude - policy.latitude)
  const longitude = radians(point.longitude - policy.longitude)
  const haversine = Math.sin(latitude / 2) ** 2 + Math.sin(longitude / 2) ** 2 *
    Math.cos(radians(point.latitude)) * Math.cos(radians(policy.latitude))
  const distance = 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, haversine)))
  if (distance > policy.radiusMeters) {
    throw new LocationRequired('Move closer to the venue to join, or ask staff for a walk-in ticket.')
  }
  if (distance + point.accuracy > policy.radiusMeters) {
    throw new LocationRequired('Your location reading is too imprecise. Try again near the venue or ask staff for a walk-in ticket.')
  }
}
