// babel-preset-expo wires expo-router, the Reanimated/worklets plugin and EXPO_PUBLIC_* inlining.
module.exports = (api) => {
  api.cache(true);
  return { presets: ['babel-preset-expo'] };
};
