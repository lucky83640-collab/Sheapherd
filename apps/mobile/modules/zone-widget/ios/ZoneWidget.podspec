Pod::Spec.new do |s|
  s.name           = 'ZoneWidget'
  s.version        = '1.0.0'
  s.summary        = 'Position partagée avec le widget de zone de Sheapherd'
  s.description    = s.summary
  s.author         = 'Sheapherd'
  s.homepage       = 'https://github.com/lucky83640-collab/Sheapherd'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
