Pod::Spec.new do |s|
  s.name           = 'Sparkling-DebugTool'
  s.version        = "2.1.0-rc.12"
  s.summary        = "Sparkling debug tool SDK"
  s.description    = "Sparkling debug tool SDK"
  s.license        = { :type => 'Apache-2.0' }
  s.author         = 'TikTok'
  s.homepage       = 'https://github.com/tiktok/sparkling'
  s.platforms      = { :ios => '12.0' }
  s.swift_version  = '5.7'
  s.source         = { git: 'https://github.com/tiktok/sparkling.git', tag: s.version.to_s }
  s.static_framework = true

  s.source_files = [
    'Sources/**/*.{h,m,swift}'
  ]

  s.resource_bundles = {
    'SparklingDebugToolAssets' => [
      'packages/sparkling-debug-tool/ios/Resources/**/*.{png,xcassets,json}',
      'ios/Resources/**/*.{png,xcassets,json}',
      'Resources/**/*.{png,xcassets,json}'
    ]
  }

  s.dependency 'Lynx', '>= 3.9.0', '< 4.4.0'
  s.dependency 'LynxService/Devtool', '>= 3.9.0', '< 4.4.0'
  s.dependency 'LynxDevtool/Framework', '>= 3.9.0', '< 4.4.0'
  s.dependency 'DebugRouter'
  # enableAllSessions() needs the socket transport to be compiled into DebugRouter.
  s.dependency 'DebugRouter/MessageTransceiverEnable'
end
