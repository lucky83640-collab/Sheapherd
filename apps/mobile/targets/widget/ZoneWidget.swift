import SwiftUI
import WidgetKit

@main
struct SheapherdWidgets: WidgetBundle {
  var body: some Widget { ZoneWidget() }
}

struct ZoneWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ZoneWidget", provider: ZoneProvider()) { entry in
      ZoneView(state: entry.state)
        .environment(\.locale, Locale(identifier: "fr_FR")) // textes en français, dates aussi
        .containerBackground(.background, for: .widget)
    }
    .configurationDisplayName("Ma zone")
    .description("Le quartier où tu es et son niveau de vigilance.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
  }
}

/// Berger si le téléphone est en français, Shepherd sinon. Même règle que apps/mobile/src/appNameRule.ts.
private let appName =
  Bundle.preferredLocalizations(from: ["en", "fr"], forPreferences: Locale.preferredLanguages).first == "fr" ? "Berger" : "Shepherd"

/// Mêmes couleurs que `vigilanceSolid` (apps/mobile/src/theme.ts).
private let levelColors: [Color] = [
  Color(red: 0.204, green: 0.780, blue: 0.349),
  Color(red: 1.000, green: 0.800, blue: 0.000),
  Color(red: 1.000, green: 0.584, blue: 0.000),
  Color(red: 1.000, green: 0.369, blue: 0.227),
  Color(red: 0.769, green: 0.086, blue: 0.110),
]

struct ZoneView: View {
  @Environment(\.widgetFamily) private var family
  let state: ZoneState

  var body: some View {
    switch family {
    case .accessoryInline: inline
    case .accessoryCircular: circular
    case .accessoryRectangular: rectangular
    case .systemMedium: medium
    default: small
    }
  }

  // MARK: Écran d'accueil

  @ViewBuilder private var small: some View {
    if case .current(let zone, let seen) = state {
      VStack(alignment: .leading, spacing: 4) {
        header(zone)
        Spacer(minLength: 0)
        Text(zone.quartier).font(.headline).lineLimit(1).minimumScaleFactor(0.6).privacySensitive()
        Text(zone.area).font(.caption).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8).privacySensitive()
        Spacer(minLength: 0)
        LevelBar(level: zone.level)
        Text("Vigilance \(zone.levelName.lowercased())").font(.caption.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
        seenText(seen)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    } else {
      message
    }
  }

  @ViewBuilder private var medium: some View {
    if case .current(let zone, let seen) = state {
      VStack(alignment: .leading, spacing: 5) {
        HStack {
          logo
          Text(zone.quartier).font(.title3.bold()).lineLimit(1).minimumScaleFactor(0.7).privacySensitive()
          Spacer()
          dayNight(zone)
        }
        Text(zone.area).font(.subheadline).foregroundStyle(.secondary).lineLimit(1).privacySensitive()
        LevelBar(level: zone.level)
        Text("Vigilance \(zone.levelName.lowercased())").font(.subheadline.weight(.semibold)).lineLimit(1)
        Spacer(minLength: 0)
        Text(zone.reasons).font(.caption2).foregroundStyle(.secondary).lineLimit(2)
        seenText(seen)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    } else {
      message
    }
  }

  private func header(_ zone: Zone) -> some View {
    HStack {
      logo
      Spacer()
      dayNight(zone)
    }
  }

  private var logo: some View {
    Image("logo").resizable().scaledToFit().frame(width: 24, height: 24).accessibilityHidden(true)
  }

  private func dayNight(_ zone: Zone) -> some View {
    Label(zone.night ? "Nuit" : "Jour", systemImage: zone.night ? "moon.fill" : "sun.max.fill")
      .font(.caption2).foregroundStyle(.secondary)
  }

  private func seenText(_ date: Date) -> some View {
    Text("Position de \(date, format: .dateTime.hour().minute())").font(.caption2).foregroundStyle(.secondary).lineLimit(1)
  }

  private var message: some View {
    VStack(alignment: .leading, spacing: 6) {
      Image(systemName: texts.icon).font(.title3).foregroundStyle(.secondary)
      Spacer(minLength: 0)
      Text(texts.title).font(.subheadline.weight(.semibold)).lineLimit(2).minimumScaleFactor(0.8)
      Text(texts.detail).font(.caption).foregroundStyle(.secondary).lineLimit(3).minimumScaleFactor(0.8).privacySensitive()
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  // MARK: Écran verrouillé (une seule couleur : le niveau est écrit et dessiné en barres)

  @ViewBuilder private var inline: some View {
    if case .current(let zone, _) = state {
      Label("\(zone.quartier) · \(zone.levelName.lowercased())", systemImage: "location.fill").privacySensitive()
    } else {
      Label(texts.short, systemImage: texts.icon)
    }
  }

  @ViewBuilder private var circular: some View {
    ZStack {
      AccessoryWidgetBackground()
      if case .current(let zone, _) = state {
        VStack(spacing: 3) {
          Image(systemName: zone.night ? "moon.fill" : "location.fill").font(.caption2)
          Text(zone.levelName).font(.system(size: 11, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.6)
          LevelBar(level: zone.level, height: 3).padding(.horizontal, 10)
        }
        .padding(.horizontal, 3)
      } else {
        Image(systemName: texts.icon).font(.title3)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(accessibilityText)
  }

  @ViewBuilder private var rectangular: some View {
    VStack(alignment: .leading, spacing: 2) {
      if case .current(let zone, let seen) = state {
        Text(zone.quartier).font(.headline).lineLimit(1).minimumScaleFactor(0.8).privacySensitive()
        Text("Vigilance \(zone.levelName.lowercased())").font(.caption).lineLimit(1).minimumScaleFactor(0.8)
        HStack(spacing: 6) {
          LevelBar(level: zone.level, height: 4)
          Text(seen, format: .dateTime.hour().minute()).font(.caption2).foregroundStyle(.secondary)
        }
      } else {
        Label(texts.title, systemImage: texts.icon).font(.caption.weight(.semibold)).lineLimit(2)
        Text(texts.detail).font(.caption2).foregroundStyle(.secondary).lineLimit(2).minimumScaleFactor(0.8).privacySensitive()
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private var accessibilityText: String {
    if case .current(let zone, _) = state { return "Vigilance \(zone.levelName.lowercased())" }
    return texts.title
  }

  private var texts: (icon: String, title: String, short: String, detail: String) {
    switch state {
    case .current: return ("location.fill", "", "", "")
    case .stale(let quartier, let seen):
      let time = seen.formatted(.dateTime.weekday(.abbreviated).hour().minute().locale(Locale(identifier: "fr_FR")))
      return ("clock.arrow.circlepath", "Zone à actualiser", "Zone à actualiser", "\(quartier), \(time). Ouvre \(appName) pour actualiser.")
    case .outside: return ("map", "Pas de données ici", "Pas de données ici", "\(appName) couvre Marseille pour l'instant.")
    case .imprecise:
      return ("location.slash", "Position trop floue", "Position trop floue", "Active « Position exacte » pour \(appName) dans Réglages.")
    case .noLocation: return ("location.slash", "Position inconnue", "Position inconnue", "Ouvre \(appName) pour actualiser.")
    case .needsPermission:
      return ("location.slash", "Position non autorisée", "Position non autorisée", "Ouvre \(appName) pour activer ta position.")
    }
  }
}

/// Cinq segments : le niveau reste lisible sans la couleur.
struct LevelBar: View {
  @Environment(\.widgetRenderingMode) private var mode
  let level: Int
  var height: CGFloat = 6

  var body: some View {
    HStack(spacing: 3) {
      ForEach(0..<5, id: \.self) { i in
        Capsule()
          .fill(i <= level ? AnyShapeStyle(mode == .fullColor ? levelColors[level] : .primary) : AnyShapeStyle(.primary.opacity(0.18)))
          .frame(height: height)
      }
    }
    .accessibilityHidden(true)
  }
}
