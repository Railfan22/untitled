import Foundation
import Network

/// The console's address: a name, IPv4 ("192.168.1.20") or IPv6
/// ("2001:db8::7", or "fe80::1%en0", which needs its %network to work).
enum HostAddress {
    /// What someone typed, with or without brackets and a port:
    /// "192.168.1.20", "192.168.1.20:8090", "2001:db8::7", "[2001:db8::7]:8090".
    /// nil if it can't be an address.
    static func parse(_ typed: String) -> (host: String, port: Int?)? {
        var host = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        var port: Int?
        func number(_ text: Substring) -> Int? {
            guard let value = Int(text), (1...65535).contains(value) else { return nil }
            return value
        }
        if host.hasPrefix("[") {
            guard let close = host.firstIndex(of: "]") else { return nil }
            let rest = host[host.index(after: close)...]
            if !rest.isEmpty {
                guard rest.hasPrefix(":"), let value = number(rest.dropFirst()) else { return nil }
                port = value
            }
            host = String(host[host.index(after: host.startIndex)..<close])
            guard isIPv6(host) else { return nil }
        } else if host.filter({ $0 == ":" }).count == 1 {
            let parts = host.split(separator: ":", omittingEmptySubsequences: false)
            guard let value = number(parts[1]) else { return nil }
            port = value
            host = String(parts[0])
        } else if host.contains(":") {
            guard isIPv6(host) else { return nil }
        }
        guard !host.isEmpty, !host.contains(where: { $0.isWhitespace || $0 == "/" }) else { return nil }
        return (host, port)
    }

    /// How it goes in a URL: IPv6 in brackets, with the % of its %network escaped.
    static func forURL(_ host: String) -> String {
        guard host.contains(":") else { return host }
        return "[" + host.replacingOccurrences(of: "%", with: "%25") + "]"
    }

    /// 192.0.0.0 to 192.0.0.7: what a device gives itself on an IPv6-only
    /// network. It can never be another device (here it's the iPhone itself).
    static func isOnlyThisDevice(_ host: String) -> Bool {
        guard let address = IPv4Address(host) else { return false }
        let bytes = [UInt8](address.rawValue)
        return bytes[0] == 192 && bytes[1] == 0 && bytes[2] == 0 && bytes[3] < 8
    }

    private static func isIPv6(_ host: String) -> Bool {
        let parts = host.split(separator: "%", maxSplits: 1, omittingEmptySubsequences: false)
        if parts.count == 2 && parts[1].isEmpty { return false }
        return IPv6Address(String(parts[0])) != nil
    }
}
