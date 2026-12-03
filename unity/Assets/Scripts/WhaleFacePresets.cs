using UnityEngine;

/// <summary>
/// 表情直驱表：不依赖 CubismExpressionController，直接把表情参数写进模型。
/// key1..key13 是大肥鱼系模型的表情开关（黑脸/落泪/圈圈眼/爱心眼/＞＜/屑屑眼/脸红/加载/大牙/钢盆/黑框眼镜/单片眼镜/流冷汗），
/// 标准五官参数（眉/眼/嘴）作增量偏移；模型缺任何参数时由 Set/SetDelta 静默跳过，
/// 所以同一套预设对 Whale-v2（27 参数）和大肥鱼（509 参数）都安全。
/// </summary>
public static class WhaleFacePresets
{
    public struct FaceParam
    {
        public string id;
        public float value;
        public bool delta; // true = 相对当前值增量；false = 绝对写入
    }

    /// <summary>平静：把所有 key 表情开关归零。</summary>
    static readonly FaceParam[] Calm =
    {
        new FaceParam { id = "key1", value = 0f }, new FaceParam { id = "key2", value = 0f },
        new FaceParam { id = "key3", value = 0f }, new FaceParam { id = "key4", value = 0f },
        new FaceParam { id = "key5", value = 0f }, new FaceParam { id = "key6", value = 0f },
        new FaceParam { id = "key7", value = 0f }, new FaceParam { id = "key8", value = 0f },
        new FaceParam { id = "key9", value = 0f }, new FaceParam { id = "key10", value = 0f },
        new FaceParam { id = "key11", value = 0f }, new FaceParam { id = "key12", value = 0f },
        new FaceParam { id = "key13", value = 0f }
    };

    static readonly FaceParam[] Blush =
    {
        new FaceParam { id = "key7", value = 1f },
        new FaceParam { id = "ParamBrowLY", value = 0.15f, delta = true },
        new FaceParam { id = "ParamBrowRY", value = 0.15f, delta = true },
        new FaceParam { id = "ParamMouthForm", value = 0.25f, delta = true }
    };

    static readonly FaceParam[] Heart =
    {
        new FaceParam { id = "key4", value = 1f },
        new FaceParam { id = "key3", value = 0f }, new FaceParam { id = "key5", value = 0f },
        new FaceParam { id = "key6", value = 0f },
        new FaceParam { id = "ParamEyeLOpen", value = -0.15f, delta = true },
        new FaceParam { id = "ParamEyeROpen", value = -0.15f, delta = true },
        new FaceParam { id = "ParamBrowLY", value = 0.12f, delta = true },
        new FaceParam { id = "ParamBrowRY", value = 0.12f, delta = true },
        new FaceParam { id = "ParamMouthForm", value = 0.4f, delta = true }
    };

    static readonly FaceParam[] Annoyed =
    {
        new FaceParam { id = "key5", value = 1f },
        new FaceParam { id = "key3", value = 0f }, new FaceParam { id = "key4", value = 0f },
        new FaceParam { id = "key6", value = 0f },
        new FaceParam { id = "ParamBrowLY", value = -0.22f, delta = true },
        new FaceParam { id = "ParamBrowRY", value = -0.22f, delta = true },
        new FaceParam { id = "ParamEyeLOpen", value = 0.1f, delta = true },
        new FaceParam { id = "ParamEyeROpen", value = 0.1f, delta = true },
        new FaceParam { id = "ParamMouthForm", value = -0.3f, delta = true },
        new FaceParam { id = "ParamMouthOpenY", value = 0.12f, delta = true }
    };

    static readonly FaceParam[] Smug =
    {
        new FaceParam { id = "key6", value = 1f },
        new FaceParam { id = "key3", value = 0f }, new FaceParam { id = "key5", value = 0f },
        new FaceParam { id = "ParamEyeLOpen", value = -0.35f, delta = true },
        new FaceParam { id = "ParamEyeROpen", value = -0.35f, delta = true },
        new FaceParam { id = "ParamBrowLY", value = 0.2f, delta = true },
        new FaceParam { id = "ParamBrowRY", value = 0.2f, delta = true },
        new FaceParam { id = "ParamMouthForm", value = 0.45f, delta = true }
    };

    static readonly FaceParam[] Cry =
    {
        new FaceParam { id = "key2", value = 1f },
        new FaceParam { id = "ParamBrowLY", value = -0.18f, delta = true },
        new FaceParam { id = "ParamBrowRY", value = -0.18f, delta = true },
        new FaceParam { id = "ParamEyeLOpen", value = -0.1f, delta = true },
        new FaceParam { id = "ParamEyeROpen", value = -0.1f, delta = true },
        new FaceParam { id = "ParamMouthForm", value = -0.35f, delta = true }
    };

    static readonly FaceParam[] Sweat =
    {
        new FaceParam { id = "key13", value = 1f },
        new FaceParam { id = "ParamBrowLY", value = 0.2f, delta = true },
        new FaceParam { id = "ParamBrowRY", value = 0.2f, delta = true },
        new FaceParam { id = "ParamEyeLOpen", value = 0.15f, delta = true },
        new FaceParam { id = "ParamEyeROpen", value = 0.15f, delta = true },
        new FaceParam { id = "ParamMouthForm", value = -0.15f, delta = true }
    };

    static readonly FaceParam[] BlackFace =
    {
        new FaceParam { id = "key1", value = 1f }
    };

    static readonly FaceParam[] Teeth =
    {
        new FaceParam { id = "key9", value = 1f }
    };

    static readonly FaceParam[] Spiral =
    {
        new FaceParam { id = "key3", value = 1f },
        new FaceParam { id = "key4", value = 0f }, new FaceParam { id = "key5", value = 0f },
        new FaceParam { id = "key6", value = 0f }
    };

    public static FaceParam[] Get(string name)
    {
        switch ((name ?? "").Trim())
        {
            case "脸红": return Blush;
            case "爱心眼": return Heart;
            case "＞＜": return Annoyed;
            case "屑屑眼": return Smug;
            case "流泪": return Cry;
            case "流冷汗": return Sweat;
            case "黑脸": return BlackFace;
            case "兔牙": return Teeth;
            case "圈圈眼": return Spiral;
            default: return Calm;
        }
    }
}
