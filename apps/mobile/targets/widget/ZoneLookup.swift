import CoreLocation
import Foundation

/// Niveaux de vigilance de Marseille embarqués dans le widget (voir docs/WIDGET.md).
/// Tout se calcule sur le téléphone : pas de réseau, la position n'est envoyée nulle part.
struct ZoneData: Decodable {
  let city: String
  let cellRadius: Double
  let areas: [Area]
  let quartiers: [Quartier]
  let cells: [[Int]]

  struct Area: Decodable {
    let name: String
    let effect: Double
    init(from decoder: Decoder) throws {
      var c = try decoder.unkeyedContainer()
      name = try c.decode(String.self)
      effect = try c.decode(Double.self)
    }
  }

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
      area: area?.name ?? city,
      level: best[night ? 4 : 3],
      night: night,
      reasons: reasons(area: area, lighting: best[5], night: night)
    )
  }

  private func reasons(area: Area?, lighting: Int, night: Bool) -> [String] {
    var out: [String] = []
    if night {
      if lighting == 0 { out.append("Peu d'éclairage la nuit") }
      if lighting == 2 { out.append("Rues bien éclairées la nuit") }
    }
    if let area {
      if area.effect > 1.05 {
        out.append("Plus de faits recensés que la médiane de la ville")
      } else if area.effect < 0.95 {
        out.append("Moins de faits recensés que la médiane de la ville")
      } else {
        out.append("Faits recensés proches de la médiane de la ville")
      }
    }
    return out
  }
}

struct Zone: Equatable {
  let quartier: String
  let area: String
  let level: Int
  let night: Bool
  let reasons: [String]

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
