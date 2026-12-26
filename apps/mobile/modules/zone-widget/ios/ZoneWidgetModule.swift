import CoreLocation
import ExpoModulesCore

public class ZoneWidgetModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ZoneWidget")

    AsyncFunction("isEnabled") { () -> Bool in
      ZoneLocationService.shared.isEnabled
    }.runOnQueue(.main)

    AsyncFunction("enable") {
      ZoneLocationService.shared.enable()
    }.runOnQueue(.main)

    AsyncFunction("disable") {
      ZoneLocationService.shared.disable()
    }.runOnQueue(.main)

    AsyncFunction("update") { (lat: Double, lng: Double, accuracy: Double, timestampMs: Double) in
      ZoneLocationService.shared.save(
        CLLocation(
          coordinate: CLLocationCoordinate2D(latitude: lat, longitude: lng),
          altitude: 0, horizontalAccuracy: accuracy, verticalAccuracy: -1,
          timestamp: Date(timeIntervalSince1970: timestampMs / 1000)
        )
      )
    }.runOnQueue(.main)
  }
}

/// Reprend le suivi au lancement, même quand iOS relance l'app en arrière-plan.
public class ZoneWidgetAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    ZoneLocationService.shared.resume()
    return true
  }
}
