import CoreLocation
import UIKit
import WidgetKit

/// Suit les déplacements quand l'app est fermée, pour tenir le widget à jour.
///
/// Rien ne démarre sans l'accord donné dans l'app (`enable`) ET l'autorisation « Toujours » d'iOS.
/// Batterie : pas de GPS en continu. iOS réveille l'app quand on sort d'un cercle d'environ 150 m
/// ou quand on change d'antenne ; l'app relève alors une seule position.
/// Vie privée : seule la dernière position est gardée, sur le téléphone, et `disable` l'efface.
final class ZoneLocationService: NSObject, CLLocationManagerDelegate {
  static let shared = ZoneLocationService()

  private enum Key {
    static let enabled = "zoneWidget.background"
    static let location = "zoneWidget.lastLocation"
  }
  private static let regionId = "sheapherd.widget.here"
  private static let regionRadius: CLLocationDistance = 150
  /// En dessous, le widget est déjà juste : on économise les mises à jour qu'iOS limite chaque jour.
  private static let minMove: CLLocationDistance = 80
  private static let minAge: TimeInterval = 10 * 60

  /// Le groupe partagé avec le widget suit l'identifiant de l'app (voir app.json).
  private let defaults = UserDefaults(suiteName: "group.\(Bundle.main.bundleIdentifier ?? "app.sheapherd")")
  private lazy var manager: CLLocationManager = {
    let m = CLLocationManager()
    m.delegate = self
    m.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
    return m
  }()
  private static let goodAccuracy: CLLocationAccuracy = 200
  private var coarseLocation: CLLocation?
  private var backgroundTask: UIBackgroundTaskIdentifier = .invalid

  var isEnabled: Bool { defaults?.bool(forKey: Key.enabled) ?? false }

  func enable() {
    defaults?.set(true, forKey: Key.enabled)
    resume()
  }

  func disable() {
    defaults?.removeObject(forKey: Key.enabled)
    defaults?.removeObject(forKey: Key.location)
    stopMonitoring()
    WidgetCenter.shared.reloadAllTimelines()
  }

  /// Appelé à chaque lancement, y compris quand iOS relance l'app en arrière-plan après un déplacement.
  func resume() {
    guard isEnabled else { return }
    guard manager.authorizationStatus == .authorizedAlways else {
      stopMonitoring()
      return
    }
    manager.startMonitoringSignificantLocationChanges()
    requestFix()
  }

  /// Position déjà connue de l'app ouverte. Ignorée tant que la mise à jour en arrière-plan n'est pas activée.
  func save(_ location: CLLocation) {
    guard isEnabled, location.horizontalAccuracy >= 0 else { return }
    if let last = lastLocation {
      guard location.timestamp > last.timestamp else { return }
      let moved = location.distance(from: last)
      let age = location.timestamp.timeIntervalSince(last.timestamp)
      guard moved >= Self.minMove || age >= Self.minAge || location.horizontalAccuracy < last.horizontalAccuracy / 2 else { return }
    }
    defaults?.set(
      [
        "lat": location.coordinate.latitude,
        "lng": location.coordinate.longitude,
        "accuracy": location.horizontalAccuracy,
        "timestamp": location.timestamp.timeIntervalSince1970,
      ],
      forKey: Key.location
    )
    armRegion(around: location)
    WidgetCenter.shared.reloadAllTimelines()
  }

  private var lastLocation: CLLocation? {
    guard let d = defaults?.dictionary(forKey: Key.location) as? [String: Double],
      let lat = d["lat"], let lng = d["lng"], let accuracy = d["accuracy"], let time = d["timestamp"]
    else { return nil }
    return CLLocation(
      coordinate: CLLocationCoordinate2D(latitude: lat, longitude: lng),
      altitude: 0, horizontalAccuracy: accuracy, verticalAccuracy: -1,
      timestamp: Date(timeIntervalSince1970: time)
    )
  }

  private func armRegion(around location: CLLocation) {
    guard manager.authorizationStatus == .authorizedAlways,
      CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self)
    else { return }
    let region = CLCircularRegion(center: location.coordinate, radius: Self.regionRadius, identifier: Self.regionId)
    region.notifyOnEntry = false
    region.notifyOnExit = true
    manager.startMonitoring(for: region) // remplace le cercle précédent (même identifiant)
  }

  private func stopMonitoring() {
    manager.stopMonitoringSignificantLocationChanges()
    for region in manager.monitoredRegions where region.identifier == Self.regionId {
      manager.stopMonitoring(for: region)
    }
  }

  /// Relève une position précise pendant les quelques secondes qu'iOS accorde au réveil.
  private func requestFix() {
    guard backgroundTask == .invalid else { return }
    backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "zone-widget") { [weak self] in
      self?.finishFix()
    }
    let task = backgroundTask
    DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in
      if self?.backgroundTask == task { self?.finishFix() }
    }
    manager.requestLocation()
  }

  /// Sans position précise, on garde la grossière : le widget dira « position trop floue »
  /// au lieu de continuer à afficher l'ancienne zone.
  private func finishFix() {
    if let coarse = coarseLocation { save(coarse) }
    coarseLocation = nil
    guard backgroundTask != .invalid else { return }
    UIApplication.shared.endBackgroundTask(backgroundTask)
    backgroundTask = .invalid
  }

  // MARK: - CLLocationManagerDelegate

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard isEnabled, let location = locations.last else { return }
    // Le réveil « changement d'antenne » donne une position grossière, ou gardée en mémoire par iOS :
    // on attend la précise et récente.
    if location.horizontalAccuracy > Self.goodAccuracy || location.timestamp.timeIntervalSinceNow < -60 {
      coarseLocation = location
      requestFix()
    } else {
      coarseLocation = nil
      save(location)
      finishFix()
    }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    finishFix()
  }

  func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
    guard isEnabled, region.identifier == Self.regionId else { return }
    requestFix()
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    // Autorisation retirée dans les réglages : on arrête tout de suite. Redonnée : on reprend.
    guard isEnabled else { return }
    if manager.authorizationStatus == .authorizedAlways {
      manager.startMonitoringSignificantLocationChanges()
    } else {
      defaults?.removeObject(forKey: Key.location)
      stopMonitoring()
      WidgetCenter.shared.reloadAllTimelines()
    }
  }
}
