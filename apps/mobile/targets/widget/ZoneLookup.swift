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

enum DayNight {
  /// Mêmes heures que la carte de l'app : nuit de 20 h à 7 h.
  static func isNight(_ date: Date) -> Bool {
    let h = Calendar.current.component(.hour, from: date)
    return h >= 20 || h < 7
  }

  static func nextChange(after date: Date) -> Date {
    let times = [7, 20].compactMap {
      Calendar.current.nextDate(after: date, matching: DateComponents(hour: $0, minute: 0), matchingPolicy: .nextTime)
    }
    return times.min() ?? date.addingTimeInterval(3600)
  }
}
