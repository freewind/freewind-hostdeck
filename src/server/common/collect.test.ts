import { describe, expect, it } from "vitest"
import {
  parseHdiutilImageDevices,
  parseLinuxDiskVolumes,
  parseLinuxMemoryPressureLevel,
  parseMacDiskVolumes,
  parseMacMemoryPressureLevel,
} from "./collect"

describe("parseMacMemoryPressureLevel", () => {
  it("按 macOS 内核压力等级映射 1/2/4", () => {
    expect(parseMacMemoryPressureLevel("1\n")).toBe("ok")
    expect(parseMacMemoryPressureLevel("2")).toBe("warn")
    expect(parseMacMemoryPressureLevel(" 4 ")).toBe("high")
  })

  it("遇到未知值时返回 null，不强行假定正常", () => {
    expect(parseMacMemoryPressureLevel("")).toBeNull()
    expect(parseMacMemoryPressureLevel("0")).toBeNull()
    expect(parseMacMemoryPressureLevel("8")).toBeNull()
  })
})

describe("parseLinuxMemoryPressureLevel", () => {
  const normalPsi = [
    "some avg10=0.00 avg60=0.10 avg300=0.05 total=1234",
    "full avg10=0.00 avg60=0.00 avg300=0.00 total=0",
  ].join("\n")

  it("PSI 与物理内存都充裕时返回 ok", () => {
    expect(parseLinuxMemoryPressureLevel(normalPsi, 100, 50)).toBe("ok")
  })

  it("PSI 正常但物理内存占用偏高或紧张时按占用率升级", () => {
    expect(parseLinuxMemoryPressureLevel(normalPsi, 100, 29)).toBe("warn")
    expect(parseLinuxMemoryPressureLevel(normalPsi, 100, 14)).toBe("high")
  })

  it("物理内存尚可但 PSI 出现停顿时按 PSI 升级", () => {
    const warnPsi = [
      "some avg10=12.00 avg60=10.50 avg300=5.00 total=100",
      "full avg10=0.00 avg60=0.00 avg300=0.00 total=0",
    ].join("\n")
    const highPsi = [
      "some avg10=10.00 avg60=8.00 avg300=4.00 total=100",
      "full avg10=6.00 avg60=5.00 avg300=2.00 total=100",
    ].join("\n")
    expect(parseLinuxMemoryPressureLevel(warnPsi, 100, 60)).toBe("warn")
    expect(parseLinuxMemoryPressureLevel(highPsi, 100, 60)).toBe("high")
  })

  it("不支持 PSI（空内容）时只按可用物理内存判定", () => {
    expect(parseLinuxMemoryPressureLevel("", 100, 40)).toBe("ok")
    expect(parseLinuxMemoryPressureLevel("", 100, 25)).toBe("warn")
    expect(parseLinuxMemoryPressureLevel("", 100, 10)).toBe("high")
  })
})

describe("parseHdiutilImageDevices", () => {
  it("提取所有磁盘镜像挂载的 /dev/disk 设备", () => {
    const raw = [
      "image-path      : /Users/test/Downloads/App.dmg",
      "/dev/disk4\tGUID_partition_scheme\t",
      "/dev/disk4s1\t7C3457EF-0000-11AA-AA11-00306543ECAC\t",
      "/dev/disk5\tEF57347C-0000-11AA-AA11-00306543ECAC\t",
      "/dev/disk5s1\t41504653-0000-11AA-AA11-00306543ECAC\t/Volumes/App",
    ].join("\n")
    expect([...parseHdiutilImageDevices(raw)]).toEqual([
      "/dev/disk4",
      "/dev/disk4s1",
      "/dev/disk5",
      "/dev/disk5s1",
    ])
  })
})

describe("parseMacDiskVolumes", () => {
  const dfOutput = [
    "Filesystem     1024-blocks       Used Available Capacity  iused      ifree %iused  Mounted on",
    "/dev/disk1s4s1  1000000000   10000000 500000000     2%   1000 1000    0%   /",
    "/dev/disk1s1    1000000000  490000000 500000000    50%   1000 1000    0%   /System/Volumes/Data",
    "//GUEST:@192.168.1.77/share 2000000000 500000000 1500000000 25% 1 1 0% /Volumes/share",
    "nas:/export/media 2000000000 500000000 1500000000 25% 1 1 0% /Volumes/nfs-media",
    "/dev/disk3s1       1000000     500000    500000    50%   1 1 0% /Volumes/Installer",
    "/dev/disk5s1       2000000     500000   1500000    25%   1 1 0% /Volumes/WritableDmg",
    "/dev/disk7s1     500000000  100000000 400000000    20%   1 1 0% /Volumes/BackupSSD",
  ].join("\n")

  const mountOutput = [
    "/dev/disk1s4s1 on / (apfs, sealed, local, read-only, journaled)",
    "/dev/disk1s1 on /System/Volumes/Data (apfs, local, journaled, nobrowse, root data)",
    "//GUEST:@192.168.1.77/share on /Volumes/share (smbfs, nodev, nosuid, noowners)",
    "nas:/export/media on /Volumes/nfs-media (nfs, nodev, nosuid)",
    "/dev/disk3s1 on /Volumes/Installer (apfs, local, nodev, nosuid, read-only, journaled)",
    "/dev/disk5s1 on /Volumes/WritableDmg (hfs, local, nodev, nosuid, journaled)",
    "/dev/disk7s1 on /Volumes/BackupSSD (apfs, local, nodev, nosuid, journaled)",
  ].join("\n")

  const hdiutilOutput = [
    "image-path : /Users/test/Downloads/Writable.sparseimage",
    "/dev/disk5s1\t48465300-0000-11AA-AA11-00306543ECAC\t/Volumes/WritableDmg",
  ].join("\n")

  it("剔除 SMB/NFS 网络盘、只读安装盘和 hdiutil 挂载的可写镜像，保留系统盘和本地外接盘", () => {
    const result = parseMacDiskVolumes(dfOutput, mountOutput, hdiutilOutput)
    expect(result.map((v) => v.mount)).toEqual(["/", "/Volumes/BackupSSD"])
    expect(result[0]?.name).toBe("系统盘")
    expect(result[0]?.used).toBe(490000000 * 1024)
  })

  it("剔除 cd9660/udf 光盘镜像与无 local 标志的挂载", () => {
    const isoDf = [
      "Filesystem 1024-blocks Used Available Capacity iused ifree %iused Mounted on",
      "/dev/disk1s1 100 50 50 50% 1 1 0% /System/Volumes/Data",
      "/dev/disk8s1 100 50 50 50% 1 1 0% /Volumes/UbuntuISO",
      "/dev/disk9s1 100 50 50 50% 1 1 0% /Volumes/RemoteFuse",
    ].join("\n")
    const isoMount = [
      "/dev/disk1s1 on /System/Volumes/Data (apfs, local, journaled)",
      "/dev/disk8s1 on /Volumes/UbuntuISO (cd9660, local, nodev, nosuid)",
      "/dev/disk9s1 on /Volumes/RemoteFuse (macfuse, nodev, nosuid)",
    ].join("\n")
    expect(parseMacDiskVolumes(isoDf, isoMount).map((v) => v.mount)).toEqual([
      "/",
    ])
  })
})

describe("parseLinuxDiskVolumes", () => {
  it("剔除网络共享盘、光盘/安装镜像和 loop 挂载，保留物理盘和 NTFS fuseblk", () => {
    const dfOutput = [
      "Filesystem          Type        1024-blocks      Used Available Capacity Mounted on",
      "/dev/sda1           ext4          100000000  30000000  70000000      30% /",
      "/dev/sdb1           ext4          500000000 100000000 400000000      20% /srv/data",
      "/dev/sdc1           fuseblk       400000000 200000000 200000000      50% /mnt/2T-movies",
      "/dev/sdd1           vfat          200000000  50000000 150000000      25% /mnt/1T-soft",
      "//192.168.1.77/bbb  cifs         2000000000 500000000 1500000000     25% /mnt/nas-bbb",
      "192.168.1.77:/data  nfs4         2000000000 500000000 1500000000     25% /mnt/nas-nfs",
      "user@host:/remote   fuse.sshfs   2000000000 500000000 1500000000     25% /mnt/sshfs",
      "gdrive:             fuse.rclone  2000000000 500000000 1500000000     25% /mnt/gdrive",
      "/dev/sr0            iso9660         4000000   4000000         0     100% /media/cdrom",
      "/dev/loop0          squashfs         200000    200000         0     100% /snap/core",
      "/dev/loop1          ext4             500000    300000    200000      60% /mnt/installer",
      "tmpfs               tmpfs           1000000      1000    999000       1% /tmp",
    ].join("\n")

    expect(parseLinuxDiskVolumes(dfOutput).map((v) => v.mount)).toEqual([
      "/",
      "/srv/data",
      "/mnt/2T-movies",
      "/mnt/1T-soft",
    ])
  })
})
