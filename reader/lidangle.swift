// lidangle.swift — MacBook lid angle sensor reader (Apple Silicon)
// Reads the hidden HID orientation sensor via IOHIDManager and prints the
// current lid angle (degrees) as newline-delimited values on stdout.
//
// Build:  swiftc -O reader/lidangle.swift -o reader/lidangle
// Run:    ./reader/lidangle          # continuous, ~60 Hz
//         ./reader/lidangle --once   # single reading, then exit
//
// HID identity (reverse-engineered by the community, see README):
//   VendorID 0x05AC (Apple), ProductID 0x8104 (Sensor Hub),
//   UsagePage 0x20 (Sensor), Usage 0x8A (Orientation), Feature Report ID 1.
// Raw feature report layout: [reportID, angleLow, angleHigh, ...]
//   angle = angleLow | (angleHigh << 8)   -> degrees, ~0 (closed)..~180 (open)

import Foundation
import IOKit.hid

let kVendorID = 0x05AC
let kUsagePage = 0x20
let kUsage = 0x8A
let kReportID: CFIndex = 1
let kReportLen = 3  // this device returns exactly 3 bytes; asking for more fails

// Kept alive for the whole process: if the manager is released, the device
// it owns gets closed and reads start failing.
let mgr = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(kIOHIDOptionsTypeNone))

func openSensor() -> IOHIDDevice? {
    let match: [String: Any] = [
        kIOHIDVendorIDKey as String: kVendorID,
        kIOHIDPrimaryUsagePageKey as String: kUsagePage,
        kIOHIDPrimaryUsageKey as String: kUsage,
    ]
    IOHIDManagerSetDeviceMatching(mgr, match as CFDictionary)
    guard IOHIDManagerOpen(mgr, IOOptionBits(kIOHIDOptionsTypeNone)) == kIOReturnSuccess else {
        return nil
    }
    guard let devices = IOHIDManagerCopyDevices(mgr) as? Set<IOHIDDevice>,
          let device = devices.first else {
        return nil
    }
    guard IOHIDDeviceOpen(device, IOOptionBits(kIOHIDOptionsTypeNone)) == kIOReturnSuccess else {
        return nil
    }
    return device
}

func readAngle(_ device: IOHIDDevice) -> Int? {
    var report = [UInt8](repeating: 0, count: kReportLen)
    var length = report.count
    let result = IOHIDDeviceGetReport(device, kIOHIDReportTypeFeature, kReportID, &report, &length)
    guard result == kIOReturnSuccess, length >= 3 else { return nil }
    let raw = Int(report[1]) | (Int(report[2]) << 8)
    return raw
}

// --- main ---
let once = CommandLine.arguments.contains("--once")

guard let device = openSensor() else {
    FileHandle.standardError.write("ERR no lid angle sensor found (needs Apple Silicon MacBook, M4-era)\n".data(using: .utf8)!)
    exit(2)
}

setbuf(stdout, nil) // unbuffered so downstream readers get lines immediately

repeat {
    if let raw = readAngle(device) {
        // Auto-scale: some units report centi-degrees. Normalize to degrees.
        let degrees = raw > 360 ? Double(raw) / 100.0 : Double(raw)
        print(String(format: "%.2f", degrees))
    }
    if once { break }
    usleep(16_000) // ~60 Hz
} while true
