# Adds the "ShareExtension" app-extension target to Runner.xcodeproj.
# Run on macOS (CI) before `flutter build ios`: the project is edited here with
# the xcodeproj gem instead of by hand on Windows. Safe to run twice.
#
#   ruby ios/add_share_extension.rb <host bundle id>
require 'xcodeproj'

host_id   = ARGV[0] or abort 'usage: add_share_extension.rb <host bundle id>'
ios_dir   = File.expand_path(__dir__)
proj_path = File.join(ios_dir, 'Runner.xcodeproj')
project   = Xcodeproj::Project.open(proj_path)
runner    = project.targets.find { |t| t.name == 'Runner' } or abort 'no Runner target'

if project.targets.any? { |t| t.name == 'ShareExtension' }
  puts 'ShareExtension already present'
  exit 0
end

ext = project.new_target(:app_extension, 'ShareExtension', :ios, '14.0')

group = project.main_group.find_subpath('ShareExtension', true)
group.set_source_tree('<group>')
group.set_path('ShareExtension')
swift = group.new_reference('ShareViewController.swift')
group.new_reference('Info.plist')
group.new_reference('ShareExtension.entitlements')
ext.add_file_references([swift])

ext.build_configurations.each do |c|
  s = c.build_settings
  s['PRODUCT_BUNDLE_IDENTIFIER']     = "#{host_id}.ShareExtension"
  s['PRODUCT_NAME']                  = '$(TARGET_NAME)'
  s['INFOPLIST_FILE']                = 'ShareExtension/Info.plist'
  s['CODE_SIGN_ENTITLEMENTS']        = 'ShareExtension/ShareExtension.entitlements'
  s['SWIFT_VERSION']                 = '5.0'
  s['TARGETED_DEVICE_FAMILY']        = '1,2'
  s['IPHONEOS_DEPLOYMENT_TARGET']    = '14.0'
  s['SKIP_INSTALL']                  = 'YES'
  s['APPLICATION_EXTENSION_API_ONLY'] = 'YES'
  s['GENERATE_INFOPLIST_FILE']       = 'NO'
  s['LD_RUNPATH_SEARCH_PATHS']       = ['$(inherited)', '@executable_path/Frameworks', '@executable_path/../../Frameworks']
  # Flutter's Generated.xcconfig supplies FLUTTER_BUILD_NAME / _NUMBER.
  want = c.name == 'Debug' ? 'Debug.xcconfig' : 'Release.xcconfig'
  base = project.files.find { |f| File.basename(f.path.to_s) == want }
  c.base_configuration_reference = base if base
end

runner.build_configurations.each do |c|
  c.build_settings['CODE_SIGN_ENTITLEMENTS']     = 'Runner/Runner.entitlements'
  c.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '14.0'
  c.build_settings['PRODUCT_BUNDLE_IDENTIFIER']  = host_id
end

runner.add_dependency(ext)
embed = runner.new_copy_files_build_phase('Embed Foundation Extensions')
embed.symbol_dst_subfolder_spec = :plug_ins
bf = embed.add_file_reference(ext.product_reference, true)
bf.settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }

# Flutter's "Thin Binary" script must run after the extension is embedded,
# or Xcode reports a build cycle. Put the embed phase before any script phase.
phases = runner.build_phases
phases.delete(embed)
first_script = phases.index { |p| p.is_a?(Xcodeproj::Project::Object::PBXShellScriptBuildPhase) && p.name.to_s.include?('Thin Binary') }
phases.insert(first_script || phases.length, embed)

project.save
puts "ShareExtension added (#{host_id}.ShareExtension)"
