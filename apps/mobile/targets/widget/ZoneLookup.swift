import CoreLocation
import Foundation

/// Niveaux de vigilance de Marseille embarqués dans le widget (voir docs/WIDGET.md).
/// Tout se calcule sur le téléphone : pas de réseau, la position n'est envoyée nulle part.
struct ZoneData: Decodable {
  let city: String
  let cellRadius: Double
  let areas: [String]
  let quartiers: [Quartier]
  let reasons: [String]
  /// [lat × 1e5, lng × 1e5, quartier, niveau de jour, de nuit, explication de jour, de nuit]
  let cells: [[Int]]

  struct Quartier: Decodable {
    let name: String
    let area: Int
    init(from decoder: Decoder) throws {
      var c = try decoder.unkeyedContainer()
      name = try c.decode(String.self)
      area = try c.decode(Int.self)
    }
  }

  static let shared: ZoneData? = {
    guard let url = Bundle.main.url(forResource: "marseille-widget", withExtension: "json"),
      let data = try? Data(contentsOf: url)
    else { return nil }
    return try? JSONDecoder().decode(ZoneData.self, from: data)
  }()

  /// Cellule dont le centre est le plus proche, ou nil hors de la ville couverte.
  func zone(at c: CLLocationCoordinate2D, night: Bool) -> Zone? {
    let k = cos(c.latitude * .pi / 180)
    var best: [Int]?
    var bestD = Double.infinity
    for cell in cells {
      let dLat = Double(cell[0]) / 1e5 - c.latitude
      let dLng = (Double(cell[1]) / 1e5 - c.longitude) * k
      let d = dLat * dLat + dLng * dLng
      if d < bestD {
        bestD = d
        best = cell
      }
    }
    guard let best, bestD.squareRoot() * 111_195 <= cellRadius else { return nil }
    let quartier = quartiers[best[2]]
    let area = areas.indices.contains(quartier.area) ? areas[quartier.area] : nil
    return Zone(
      quartier: quartier.name,
      area: area ?? city,
      level: best[night ? 4 : 3],
      night: night,
      reasons: reasons[best[night ? 6 : 5]]
    )
  }
}

struct Zone: Equatable {
  let quartier: String
  let area: String
  let level: Int
  let night: Bool
  let reasons: String

  /// Mêmes mots que VIGILANCE_LABELS (packages/core/src/vigilance.ts).
  var levelName: String { ["Habituelle", "Légère", "Modérée", "Élevée", "Très élevée"][level] }
}

/// Même calcul que la carte de l'app (apps/mobile/src/sun.ts) : nuit entre le coucher et le lever du soleil.
enum DayNight {
  private static let rad = Double.pi / 180
  /// 1er janvier 2000 à midi UTC.
  private static let j2000: TimeInterval = 946_728_000
  /// Hauteur du centre du soleil à son lever et à son coucher.
  private static let horizon = -0.833

  static func sunAltitude(_ date: Date, at c: CLLocationCoordinate2D) -> Double {
    let d = (date.timeIntervalSince1970 - j2000) / 86_400
    let anomaly = (357.529 + 0.98560028 * d) * rad
    let longitude = (280.459 + 0.98564736 * d + 1.915 * sin(anomaly) + 0.02 * sin(2 * anomaly)) * rad
    let tilt = (23.439 - 0.00000036 * d) * rad
    let rightAscension = atan2(cos(tilt) * sin(longitude), cos(longitude))
    let declination = asin(sin(tilt) * sin(longitude))
    let hourAngle = (280.46061837 + 360.98564736629 * d + c.longitude) * rad - rightAscension
    let latitude = c.latitude * rad
    return asin(sin(latitude) * sin(declination) + cos(latitude) * cos(declination) * cos(hourAngle)) / rad
  }

  static func isNight(_ date: Date, at c: CLLocationCoordinate2D) -> Bool {
    sunAltitude(date, at: c) < horizon
  }

  /// Prochain lever ou coucher avant `end`, à la minute près.
  static func nextChange(after date: Date, before end: Date, at c: CLLocationCoordinate2D) -> Date? {
    let night = isNight(date, at: c)
    var t = date.addingTimeInterval(60)
    while t < end {
      if isNight(t, at: c) != night { return t }
      t.addTimeInterval(60)
    }
    return nil
  }
}
