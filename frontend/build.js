const path = require('path');

// Resolve build deps from this plugin's node_modules if present, otherwise fall
// back to the Dreamview host frontend's node_modules (no separate install needed
// for a first build). Override with DREAMVIEW_HOST_FRONTEND if the layout differs.
const hostFrontend = process.env.DREAMVIEW_HOST_FRONTEND
  || path.join(__dirname, '../../../frontend');
const roots = [
  path.join(__dirname, 'node_modules'),
  path.join(hostFrontend, 'node_modules'),
];
const resolve = (name) => require.resolve(name, { paths: roots });

const webpack = require(resolve('webpack'));
const mode = process.argv[2] || 'production';

webpack({
  mode,
  context: path.join(__dirname, 'src'),
  entry: {},
  output: {
    path: path.join(__dirname, 'dist'),
    filename: '[name].[contenthash:8].js',
    chunkFilename: '[name].[contenthash:8].js',
    publicPath: 'auto',
    uniqueName: 'launcherPlugin',
    clean: true,
  },
  devtool: mode === 'development' ? 'source-map' : false,
  resolve: { extensions: ['.js', '.jsx'], modules: roots },
  resolveLoader: { modules: roots },
  module: {
    rules: [
      {
        test: /\.jsx?$/,
        exclude: /node_modules/,
        use: {
          loader: resolve('babel-loader'),
          options: {
            presets: [
              [resolve('@babel/preset-env'), { targets: { chrome: '90' } }],
              resolve('@babel/preset-react'),
            ],
          },
        },
      },
      { test: /\.css$/, use: [resolve('style-loader'), resolve('css-loader')] },
    ],
  },
  plugins: [
    new webpack.container.ModuleFederationPlugin({
      name: 'launcherPlugin',
      filename: 'remoteEntry.js',
      exposes: {
        './Plugin': './Plugin.js',
        './Workspace': './Workspace.js',
        './ModuleManager': './ModuleManager.js',
      },
      shared: {
        react: { singleton: true, requiredVersion: '16.14.0', import: false },
        'react-dom': { singleton: true, requiredVersion: '16.14.0', import: false },
      },
    }),
  ],
  performance: { hints: false },
}, (error, stats) => {
  if (error) { console.error(error); process.exitCode = 1; return; }
  console.log(stats.toString({ colors: true, modules: false }));
  if (stats.hasErrors()) process.exitCode = 1;
});
