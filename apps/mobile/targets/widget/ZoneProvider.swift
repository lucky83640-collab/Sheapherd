import CoreLocation
import Security
import WidgetKit

enum ZoneState: Equatable {
  /// Position récente.
  case current(Zone, seen: Date)
  /// Position trop vieille : on dit où on était et quand, sans afficher de niveau comme s'il était actuel.
  case stale(quartier: String, seen: Date)
  case outside
  case imprecise
  case noLocation
  case needsPermission
}

struct ZoneEntry: TimelineEntry {
  let date: Date
  let state: ZoneState
}

struct ZoneProvider: TimelineProvider {
  /// Au-delà, la zone n'est plus présentée comme actuelle.
  static let freshness: TimeInterval = 30 * 60
  /// Une cellule fait ~170 m de côté : avec une position plus floue, le niveau n'aurait pas de sens.
  static let maxAccuracy: CLLocationDistance = 250

  static let sample = ZoneEntry(
    date: .now,
    state: .current(
      Zone(
        quartier: "Le Panier", area: "2e arrondissement", level: 1, night: false,
        reasons: "Rues commerçantes fréquentées"
      ),
      seen: .now
    )
  )

  func placeholder(in context: Context) -> ZoneEntry { Self.sample }

  func getSnapshot(in context: Context, completion: @escaping (ZoneEntry) -> Void) {
    if context.isPreview { return completion(Self.sample) }
    getTimeline(in: context) { completion($0.entries[0]) }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<ZoneEntry>) -> Void) {
    Task { @MainActor in
      let fetcher = WidgetLocation()
      let own = await fetcher.current()
      let location = [own, SharedLocation.last()].compactMap { $0 }.max { $0.timestamp < $1.timestamp }
      let now = Date.now
      let entries = Self.entries(location: location, authorized: fetcher.isAuthorized, now: now)
      // iOS décide du moment réel et limite le nombre de mises à jour par jour.
      completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(15 * 60))))
    }
  }

  /// Prépare aussi l'entrée « ancienne position » : elle s'affiche à l'heure dite même si iOS ne relance pas le widget.
  static func entries(location: CLLocation?, authorized: Bool, now: Date) -> [ZoneEntry] {
    guard let location else {
      return [ZoneEntry(date: now, state: authorized ? .noLocation : .needsPermission)]
    }
    let expires = location.timestamp.addingTimeInterval(freshness)
    var dates = [now]
    if let change = DayNight.nextChange(after: now, before: expires, at: location.coordinate) { dates.append(change) }
    if expires > now { dates.append(expires) }
    return dates.map { ZoneEntry(date: $0, state: state(for: location, at: $0)) }
  }

  static func state(for location: CLLocation, at date: Date) -> ZoneState {
    let expired = date.timeIntervalSince(location.timestamp) >= freshness
    guard location.horizontalAccuracy <= maxAccuracy else { return expired ? .noLocation : .imprecise }
    guard let zone = ZoneData.shared?.zone(at: location.coordinate, night: DayNight.isNight(date, at: location.coordinate)) else {
      return expired ? .noLocation : .outside
    }
    return expired
      ? .stale(quartier: zone.quartier, seen: location.timestamp)
      : .current(zone, seen: location.timestamp)
  }
}

/// Dernière position enregistrée par l'app quand la mise à jour en arrière-plan est activée.
enum SharedLocation {
  static func last() -> CLLocation? {
    let query: [CFString: Any] = [
      kSecClass: kSecClassGenericPassword,
      kSecAttrService: "sheapherd.zoneWidget",
      kSecAttrAccount: "lastLocation",
      kSecReturnData: true,
    ]
    var result: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
      let data = result as? Data,
      let d = try? JSONDecoder().decode([String: Double].self, from: data),
      let lat = d["lat"], let lng = d["lng"], let accuracy = d["accuracy"], let time = d["timestamp"]
    else { return nil }
    return CLLocation(
      coordinate: CLLocationCoordinate2D(latitude: lat, longitude: lng),
      altitude: 0, horizontalAccuracy: accuracy, verticalAccuracy: -1,
      timestamp: Date(timeIntervalSince1970: time)
    )
  }
}

/// Demande une position depuis le widget. iOS ne la donne que si le widget a été vu récemment.
@MainActor
final class WidgetLocation: NSObject, CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private var continuation: CheckedContinuation<CLLocation?, Never>?

  var isAuthorized: Bool { manager.isAuthorizedForWidgetUpdates }

  func current(timeout: TimeInterval = 8) async -> CLLocation? {
    guard isAuthorized else { return nil }
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
    return await withCheckedContinuation { c in
      continuation = c
      manager.requestLocation()
      Task { @MainActor [weak self] in
        try? await Task.sleep(for: .seconds(timeout))
        self?.finish(nil)
      }
    }
  }

  private func finish(_ location: CLLocation?) {
    continuation?.resume(returning: location ?? manager.location)
    continuation = nil
  }

  nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    let last = locations.last
    Task { @MainActor in self.finish(last) }
  }

  nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    Task { @MainActor in self.finish(nil) }
  }
}
