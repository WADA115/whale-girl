using System;
using System.Runtime.InteropServices;
using System.Text;
using UnityEngine;

/// <summary>
/// Windows 原生打开文件对话框。避免 unity 编辑器/独立包没有 WinForms。
/// </summary>
public static class WhaleFilePicker
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct OpenFileName
    {
        public int lStructSize;
        public IntPtr hwndOwner;
        public IntPtr hInstance;
        public string lpstrFilter;
        public string lpstrCustomFilter;
        public int nMaxCustFilter;
        public int nFilterIndex;
        public StringBuilder lpstrFile;
        public int nMaxFile;
        public StringBuilder lpstrFileTitle;
        public int nMaxFileTitle;
        public string lpstrInitialDir;
        public string lpstrTitle;
        public int Flags;
        public short nFileOffset;
        public short nFileExtension;
        public string lpstrDefExt;
        public IntPtr lCustData;
        public IntPtr lpfnHook;
        public string lpTemplateName;
        public IntPtr pvReserved;
        public int dwReserved;
        public int flagsEx;
    }

    [DllImport("comdlg32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool GetOpenFileName(ref OpenFileName ofn);

    [DllImport("user32.dll")]
    private static extern IntPtr GetActiveWindow();

    const int OFN_FILEMUSTEXIST = 0x00001000;
    const int OFN_PATHMUSTEXIST = 0x00000800;
    const int OFN_NOCHANGEDIR = 0x00000008;
    const int OFN_EXPLORER = 0x00080000;

    public static string OpenImage()
    {
        var buffer = new StringBuilder(1024);
        var ofn = new OpenFileName
        {
            lStructSize = Marshal.SizeOf(typeof(OpenFileName)),
            hwndOwner = GetActiveWindow(),
            lpstrFilter = "形象 (*.png;*.jpg;*.jpeg;*.webp;*.model3.json)\0*.png;*.jpg;*.jpeg;*.webp;*.model3.json\0Live2D (*.model3.json)\0*.model3.json\0所有文件 (*.*)\0*.*\0\0",
            nFilterIndex = 1,
            lpstrFile = buffer,
            nMaxFile = buffer.Capacity,
            lpstrTitle = "选择她的形象或 Live2D 模型",
            Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER,
            lpstrDefExt = "png"
        };
        return GetOpenFileName(ref ofn) ? buffer.ToString() : "";
    }
}
