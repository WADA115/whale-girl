using System;
using System.Collections.Generic;
using System.IO;
using Live2D.Cubism.Core;
using Live2D.Cubism.Framework;
using Live2D.Cubism.Framework.Expression;
using Live2D.Cubism.Framework.Json;
using Live2D.Cubism.Framework.Motion;
using Live2D.Cubism.Framework.MotionFade;
using Live2D.Cubism.Framework.Physics;
using UnityEngine;

/// <summary>
/// 从任意目录加载外部 Live2D .model3.json（连同同目录的 moc3 / 纹理）。
/// 不做美术处理，只负责把模型生成到场景里；缩放和站位由调用方按旧模型包围盒适配。
/// </summary>
public static class WhaleLive2DLoader
{
    public static CubismModel Load(string model3JsonPath)
    {
        if (string.IsNullOrEmpty(model3JsonPath) || !File.Exists(model3JsonPath))
        {
            Debug.Log("WHALE_LIVE2D missing " + model3JsonPath);
            return null;
        }
        try
        {
            var json = CubismModel3Json.LoadAtPath(model3JsonPath, LoadAsset);
            if (json == null)
            {
                Debug.Log("WHALE_LIVE2D json failed " + model3JsonPath);
                return null;
            }
            var model = json.ToModel();
            if (model == null)
            {
                Debug.Log("WHALE_LIVE2D model failed " + model3JsonPath);
                return null;
            }
            var baseDir = Path.GetDirectoryName(model3JsonPath);
            AttachExpressions(json, model, baseDir);
            AttachMotions(json, model, baseDir);
            AttachPhysics(json, model, baseDir);
            // 关键：AttachMotions/AttachPhysics 里新增的 CubismFadeController / CubismPhysicsController
            // 都是 ICubismUpdatable，依赖 CubismUpdateController 每帧调 OnLateUpdate。
            // AttachExpressions 里的 Refresh() 早于它们，所以必须再 Refresh 一次，
            // 否则 fade 停在 0（motion 不可见）、物理不模拟（身体不摆动）。
            var update = model.GetComponent<CubismUpdateController>();
            if (update != null) update.Refresh();
            Debug.Log("WHALE_LIVE2D loaded " + model3JsonPath);
            return model;
        }
        catch (Exception error)
        {
            Debug.Log("WHALE_LIVE2D error " + error.Message);
            return null;
        }
    }

    static void AttachMotions(CubismModel3Json json, CubismModel model, string baseDir)
    {
        try
        {
            var paths = new List<string>();
            var groups = json.FileReferences.Motions.Motions;
            if (groups != null)
            {
                foreach (var group in groups)
                {
                    if (group == null) continue;
                    foreach (var motion in group)
                    {
                        if (string.IsNullOrEmpty(motion.File)) continue;
                        var file = motion.File.Replace('/', Path.DirectorySeparatorChar);
                        var path = Path.IsPathRooted(file) ? file : Path.Combine(baseDir ?? "", file);
                        if (File.Exists(path)) paths.Add(path);
                    }
                }
            }
            if (paths.Count == 0)
            {
                foreach (var path in FindFiles(baseDir, "Animation", "Animations", "Motion", "Motions"))
                {
                    if (path.EndsWith(".motion3.json", StringComparison.OrdinalIgnoreCase)) paths.Add(path);
                }
            }
            if (paths.Count == 0) return;
            // IDLE should be first so WhisperGirl/WhaleLive2DMotion.PlayIdle is safe.
            paths.Sort((a, b) =>
            {
                var ai = Path.GetFileName(a).IndexOf("idle", StringComparison.OrdinalIgnoreCase) >= 0 ? 0 : 1;
                var bi = Path.GetFileName(b).IndexOf("idle", StringComparison.OrdinalIgnoreCase) >= 0 ? 0 : 1;
                return ai != bi ? ai.CompareTo(bi) : string.Compare(a, b, StringComparison.OrdinalIgnoreCase);
            });

            var clips = new List<AnimationClip>();
            var fadeMotions = new List<CubismFadeMotionData>();
            var ids = new List<int>();
            var nextId = 1;
            foreach (var path in paths)
            {
                var motionJson = CubismMotion3Json.LoadFrom(File.ReadAllText(path));
                if (motionJson == null) continue;
                var clip = motionJson.ToAnimationClip();
                if (clip == null) continue;
                // Runtime-generated clips are marked legacy by Cubism's importer;
                // Playables (CubismMotionController) require a non-legacy clip.
                clip.legacy = false;
                clip.name = Path.GetFileName(path).Replace(".motion3.json", "").Replace(".json", "");
                var id = nextId++;
                clip.events = new[]
                {
                    new AnimationEvent { time = 0f, functionName = "InstanceId", intParameter = id }
                };
                var fade = CubismFadeMotionData.CreateInstance(motionJson, clip.name, clip.length, false, true, json);
                clips.Add(clip);
                fadeMotions.Add(fade);
                ids.Add(id);
            }
            if (clips.Count == 0) return;
            var fadeList = ScriptableObject.CreateInstance<CubismFadeMotionList>();
            fadeList.MotionInstanceIds = ids.ToArray();
            fadeList.CubismFadeMotionObjects = fadeMotions.ToArray();
            var fadeController = model.GetComponent<CubismFadeController>();
            if (fadeController == null) fadeController = model.gameObject.AddComponent<CubismFadeController>();
            fadeController.CubismFadeMotionList = fadeList;
            if (model.GetComponent<Animator>() == null) model.gameObject.AddComponent<Animator>();
            var motionController = model.GetComponent<CubismMotionController>();
            if (motionController == null) motionController = model.gameObject.AddComponent<CubismMotionController>();
            var player = model.gameObject.GetComponent<WhaleLive2DMotion>();
            if (player == null) player = model.gameObject.AddComponent<WhaleLive2DMotion>();
            player.Controller = motionController;
            player.Clips = clips.ToArray();
            player.FadeMotions = fadeMotions.ToArray();
            player.ClipNames = new string[clips.Count];
            for (var i = 0; i < clips.Count; i++)
                player.ClipNames[i] = clips[i] != null ? clips[i].name : "";
            var stateMachine = model.GetComponent<WhaleActionStateMachine>();
            if (stateMachine == null) stateMachine = model.gameObject.AddComponent<WhaleActionStateMachine>();
            stateMachine.Motion = player;
            Debug.Log("WHALE_MOTIONS loaded=" + clips.Count);
        }
        catch (Exception error)
        {
            Debug.Log("WHALE_MOTIONS failed " + error.Message);
        }
    }

    static void AttachPhysics(CubismModel3Json json, CubismModel model, string baseDir)
    {
        try
        {
            // 大肥鱼系模型的身体摆动是 physics3.json 驱动的：输入标准角度/呼吸参数，
            // 输出肩膀/盆骨/腿等身体形变参数。不加载物理，写 ParamAngleX 等标准参数
            // 完全不可见（它们只喂物理，不直接绑定网格）。
            var file = json.FileReferences.Physics;
            if (string.IsNullOrEmpty(file)) return;
            file = file.Replace('/', Path.DirectorySeparatorChar);
            var path = Path.IsPathRooted(file) ? file : Path.Combine(baseDir ?? "", file);
            if (!File.Exists(path)) return;
            var physicsJson = CubismPhysics3Json.LoadFrom(File.ReadAllText(path));
            if (physicsJson == null) return;
            var controller = model.gameObject.GetComponent<CubismPhysicsController>();
            if (controller == null) controller = model.gameObject.AddComponent<CubismPhysicsController>();
            controller.Initialize(physicsJson.ToRig());
            Debug.Log("WHALE_PHYSICS loaded " + path);
        }
        catch (Exception error)
        {
            Debug.Log("WHALE_PHYSICS failed " + error.Message);
        }
    }

    static void AttachExpressions(CubismModel3Json json, CubismModel model, string baseDir)
    {
        try
        {
            var expressions = new List<CubismExp3Json>();
            var names = new List<string>();

            // Standard model3.json references first.
            if (json.FileReferences.Expressions != null && json.FileReferences.Expressions.Length > 0)
            {
                var referenced = json.Expression3Jsons;
                if (referenced != null)
                {
                    for (var i = 0; i < referenced.Length; i++)
                    {
                        if (referenced[i] == null) continue;
                        expressions.Add(referenced[i]);
                        names.Add(json.FileReferences.Expressions[i].Name ?? ("expression-" + i));
                    }
                }
            }

            // Fallback: some distributed models ship Exp3/ without referencing it.
            if (expressions.Count == 0)
            {
                foreach (var path in FindFiles(baseDir, "Exp3", "Expression", "Expressions"))
                {
                    if (!path.EndsWith(".exp3.json", StringComparison.OrdinalIgnoreCase)) continue;
                    var expression = CubismExp3Json.LoadFrom(File.ReadAllText(path));
                    if (expression == null) continue;
                    expressions.Add(expression);
                    names.Add(Path.GetFileName(path).Replace(".exp3.json", ""));
                }
            }

            if (expressions.Count == 0) return;
            if (model.GetComponent<CubismUpdateController>() == null)
                model.gameObject.AddComponent<CubismUpdateController>();
            var controller = model.GetComponent<CubismExpressionController>();
            if (controller == null)
                controller = model.gameObject.AddComponent<CubismExpressionController>();
            var list = ScriptableObject.CreateInstance<CubismExpressionList>();
            list.CubismExpressionObjects = new CubismExpressionData[expressions.Count];
            for (var i = 0; i < expressions.Count; i++)
                list.CubismExpressionObjects[i] = CubismExpressionData.CreateInstance(expressions[i]);
            controller.ExpressionsList = list;
            controller.CurrentExpressionIndex = -1;
            var meta = model.gameObject.GetComponent<WhaleLive2DExpressions>();
            if (meta == null) meta = model.gameObject.AddComponent<WhaleLive2DExpressions>();
            meta.Names = names.ToArray();
            var update = model.GetComponent<CubismUpdateController>();
            if (update != null) update.Refresh();
            Debug.Log("WHALE_EXPRESSIONS loaded=" + expressions.Count);
        }
        catch (Exception error)
        {
            Debug.Log("WHALE_EXPRESSIONS failed " + error.Message);
        }
    }

    static IEnumerable<string> FindFiles(string baseDir, params string[] folderNames)
    {
        if (string.IsNullOrEmpty(baseDir) || !Directory.Exists(baseDir)) yield break;
        var found = false;
        foreach (var dir in Directory.GetDirectories(baseDir))
        {
            var name = Path.GetFileName(dir);
            if (Array.FindIndex(folderNames, x => string.Equals(x, name, StringComparison.OrdinalIgnoreCase)) < 0) continue;
            found = true;
            var files = Directory.GetFiles(dir, "*.json", SearchOption.AllDirectories);
            Array.Sort(files, StringComparer.OrdinalIgnoreCase);
            foreach (var file in files) yield return file;
        }
        if (!found)
        {
            // Also accept files placed directly beside the model.
            var files = Directory.GetFiles(baseDir, "*.json", SearchOption.TopDirectoryOnly);
            Array.Sort(files, StringComparer.OrdinalIgnoreCase);
            foreach (var file in files) yield return file;
        }
    }

    static object LoadAsset(Type type, string path)
    {
        try
        {
            var local = path.Replace('/', Path.DirectorySeparatorChar);
            if (type == typeof(string))
                return File.Exists(local) ? File.ReadAllText(local) : null;
            if (type == typeof(byte[]))
                return File.Exists(local) ? File.ReadAllBytes(local) : null;
            if (type == typeof(Texture2D))
            {
                if (!File.Exists(local)) return null;
                var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
                if (!texture.LoadImage(File.ReadAllBytes(local)))
                {
                    UnityEngine.Object.Destroy(texture);
                    return null;
                }
                texture.name = Path.GetFileNameWithoutExtension(local);
                return texture;
            }
        }
        catch (Exception error)
        {
            Debug.Log("WHALE_LIVE2D asset error " + path + " " + error.Message);
        }
        return null;
    }
}
