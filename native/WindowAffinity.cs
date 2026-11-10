using System;
using System.Runtime.InteropServices;

namespace NotchPrompter {
    public class WindowAffinity {
        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint dwAffinity);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool GetWindowDisplayAffinity(IntPtr hWnd, out uint pdwAffinity);

        public static int Main(string[] args) {
            if (args.Length < 1) {
                Console.WriteLine("Usage: set-affinity.exe <HWND> [AFFINITY_DWORD]");
                return 1;
            }

            try {
                long hwndVal;
                if (!long.TryParse(args[0], out hwndVal)) {
                    hwndVal = (long)ulong.Parse(args[0]);
                }
                IntPtr hwnd = new IntPtr(hwndVal);
                // 0x00000011 is WDA_EXCLUDEFROMCAPTURE (Windows 10 2004+ and Windows 11)
                // 0x00000001 is WDA_MONITOR
                // 0x00000000 is WDA_NONE
                uint affinity = args.Length > 1 ? uint.Parse(args[1]) : 0x00000011;

                bool result = SetWindowDisplayAffinity(hwnd, affinity);
                if (result) {
                    uint current = 0;
                    GetWindowDisplayAffinity(hwnd, out current);
                    Console.WriteLine("AFFINITY_SUCCESS: current=" + current);
                    return 0;
                } else {
                    int err = Marshal.GetLastWin32Error();
                    Console.WriteLine("AFFINITY_FAILED: error=" + err);
                    return 2;
                }
            } catch (Exception ex) {
                Console.WriteLine("AFFINITY_ERROR: " + ex.Message);
                return 3;
            }
        }
    }
}
