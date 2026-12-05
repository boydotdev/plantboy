#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;

namespace Plantboy.UnityWebSpike.Editor
{
    public static class BuildWeb
    {
        [MenuItem("Plantboy Spike/Build WebGL")]
        public static void Build()
        {
            const string outputDirectory = "Builds/WebGL";
            Directory.CreateDirectory(outputDirectory);
            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { "Assets/Scenes/UnityWebSpike.unity" },
                locationPathName = outputDirectory,
                target = BuildTarget.WebGL,
                options = BuildOptions.StrictMode
            });

            if (report.summary.result != BuildResult.Succeeded)
            {
                throw new BuildFailedException($"Unity WebGL build failed: {report.summary.result}");
            }
        }
    }
}
#endif
